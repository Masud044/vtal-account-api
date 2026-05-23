import oracledb from "oracledb";
import { getConnection } from "../../config/db.js";

// ── GET ALL ──────────────────────────────────────────────────────────────────
export async function getAllGRN() {
  const conn = await getConnection();
  try {
    const result = await conn.execute(
      `SELECT
          h.TID,
          h.GRNNO,
          TO_CHAR(h.GRNDATE, 'YYYY-MM-DD')  AS GRNDATE,
          h.CHALLANNO,
          h.PONO,
          h.USERID,
          h.STATUS                           AS MASTER_STATUS,
          COUNT(d.TID)                       AS TOTAL_ITEMS,
          SUM(CASE WHEN d.STATUS = 1 THEN 1 ELSE 0 END) AS PENDING_COUNT,
          SUM(CASE WHEN d.STATUS = 2 THEN 1 ELSE 0 END) AS APPROVED_COUNT
       FROM GRNHEADER h
       LEFT JOIN GRNDETAILS d ON d.GRNLINE = h.TID
       GROUP BY
          h.TID, h.GRNNO, h.GRNDATE,
          h.CHALLANNO, h.PONO, h.USERID, h.STATUS
       ORDER BY h.TID DESC`,
      [],
      { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );
    return result.rows;
  } finally {
    await conn.close();
  }
}

// ── GET ONE ──────────────────────────────────────────────────────────────────
export async function getGRNById(tid) {
  const conn       = await getConnection();
  const numericTid = Number(tid);
  try {
    const master = await conn.execute(
      `SELECT
          h.TID,
          h.GRNNO,
          TO_CHAR(h.GRNDATE, 'YYYY-MM-DD') AS GRNDATE,
          h.CHALLANNO,
          h.PONO,
          h.USERID,
          h.STATUS
       FROM GRNHEADER h
       WHERE h.TID = :tid`,
      { tid: numericTid },
      { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );

    if (master.rows.length === 0) return null;

    const details = await conn.execute(
      `SELECT
          TID,
          GRNLINE,
          ITEMID,
          REVQTY,
          REVTYPE,
          STORERECVTYPE,
          STOREID,
          UOM,
          COST,
          PONO,
          TO_CHAR(GRNDATE, 'YYYY-MM-DD') AS GRNDATE,
          STATUS,
          CHALLAN_NO,
          ITEMTYPE,
          UNIT_PRICE,
          SELLING_UNIT_PRICE
       FROM GRNDETAILS
       WHERE GRNLINE = :grnline
       ORDER BY TID`,
      { grnline: numericTid },
      { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );

    return { master: master.rows[0], details: details.rows };
  } finally {
    await conn.close();
  }
}

// ── CREATE ───────────────────────────────────────────────────────────────────
export async function createGRN(master, details) {
  const conn = await getConnection();
  try {
    // Step 1 — insert GRNHEADER, get generated TID back
    const masterResult = await conn.execute(
      `INSERT INTO GRNHEADER
          (GRNDATE, STATUS, USERID, PONO, CHALLANNO, GRNNO)
       VALUES
          (TO_DATE(:grndate, 'YYYY-MM-DD'), 1, :userid, :pono, :challanno, :grnno)
       RETURNING TID INTO :tid`,
      {
        grndate:   master.GRNDATE,
        userid:    master.USERID,
        pono:      master.PONO      || null,
        challanno: master.CHALLANNO || null,
        grnno:     master.GRNNO     || null,
        tid: { type: oracledb.NUMBER, dir: oracledb.BIND_OUT },
      }
    );

    const newTid = masterResult.outBinds.tid[0];

    // Step 2 — insert GRNDETAILS rows
    // STATUS is always hardcoded 1 (Pending) — never comes from frontend
    for (const item of details) {
      await conn.execute(
        `INSERT INTO GRNDETAILS
            (GRNLINE, ITEMID, REVQTY, STOREID, COST, PONO,
             ITEMTYPE, UNIT_PRICE, SELLING_UNIT_PRICE,
             UOM, REVTYPE, STORERECVTYPE, CHALLAN_NO, GRNDATE, STATUS)
         VALUES
            (:grnline, :itemid, :revqty, :storeid, :cost, :pono,
             :itemtype, :unit_price, :selling_unit_price,
             :uom, :revtype, :storerecvtype, :challan_no,
             TO_DATE(:grndate, 'YYYY-MM-DD'), 1)`,
        {
          grnline:            newTid,
          itemid:             item.ITEMID,
          revqty:             item.REVQTY             || 0,
          storeid:            item.STOREID            || null,
          cost:               item.COST               || 0,
          pono:               item.PONO               || null,
          itemtype:           item.ITEMTYPE           || null,
          unit_price:         item.UNIT_PRICE         || 0,
          selling_unit_price: item.SELLING_UNIT_PRICE || 0,
          uom:                item.UOM                || null,
          revtype:            item.REVTYPE            || null,
          storerecvtype:      item.STORERECVTYPE      || null,
          challan_no:         item.CHALLAN_NO         || null,
          grndate:            item.GRNDATE || master.GRNDATE,
        }
      );
    }

    await conn.commit();
    return newTid;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    await conn.close();
  }
}

// ── UPDATE ───────────────────────────────────────────────────────────────────
// Only PENDING (STATUS=1) detail rows are updated.
// Already-approved (STATUS=2) rows are intentionally skipped — stock is already in inventory.
export async function updateGRN(tid, master, details) {
  const conn       = await getConnection();
  const numericTid = Number(tid);
  try {
    // 1. Update master header
    await conn.execute(
      `UPDATE GRNHEADER SET
          GRNDATE   = TO_DATE(:grndate, 'YYYY-MM-DD'),
          USERID    = :userid,
          PONO      = :pono,
          CHALLANNO = :challanno,
          GRNNO     = :grnno
       WHERE TID = :tid`,
      {
        grndate:   master.GRNDATE,
        userid:    master.USERID,
        pono:      master.PONO      || null,
        challanno: master.CHALLANNO || null,
        grnno:     master.GRNNO     || null,
        tid:       numericTid,
      }
    );

    // 2. Update only PENDING detail rows (STATUS = 1)
    //    Approved rows (STATUS = 2) are never touched — stock already committed
    for (const item of details) {
      await conn.execute(
        `UPDATE GRNDETAILS SET
            ITEMID             = :itemid,
            REVQTY             = :revqty,
            STOREID            = :storeid,
            COST               = :cost,
            PONO               = :pono,
            ITEMTYPE           = :itemtype,
            UNIT_PRICE         = :unit_price,
            SELLING_UNIT_PRICE = :selling_unit_price,
            UOM                = :uom,
            REVTYPE            = :revtype,
            STORERECVTYPE      = :storerecvtype,
            CHALLAN_NO         = :challan_no,
            GRNDATE            = TO_DATE(:grndate, 'YYYY-MM-DD')
         WHERE TID     = :tid
           AND GRNLINE = :grnline
           AND STATUS  = 1`,
        {
          itemid:             item.ITEMID,
          revqty:             item.REVQTY             || 0,
          storeid:            item.STOREID            || null,
          cost:               item.COST               || 0,
          pono:               item.PONO               || null,
          itemtype:           item.ITEMTYPE           || null,
          unit_price:         item.UNIT_PRICE         || 0,
          selling_unit_price: item.SELLING_UNIT_PRICE || 0,
          uom:                item.UOM                || null,
          revtype:            item.REVTYPE            || null,
          storerecvtype:      item.STORERECVTYPE      || null,
          challan_no:         item.CHALLAN_NO         || null,
          grndate:            item.GRNDATE || master.GRNDATE,
          tid:                item.TID,
          grnline:            numericTid,
        }
      );
    }

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    await conn.close();
  }
}

// ── APPROVE ONE DETAIL ROW ───────────────────────────────────────────────────
// STATUS: 1 (Pending) → 2 (Approved)
// The DB trigger INV_UPDATE_STAT fires automatically on this UPDATE
// and adds the received qty to ITEM_STOCK using weighted average price.
export async function approveDetail(masterTid, detailTid) {
  const conn = await getConnection();
  try {
    await conn.execute(
      `UPDATE GRNDETAILS
       SET STATUS = 2
       WHERE TID     = :tid
         AND GRNLINE = :grnline
         AND STATUS  = 1`,
      { tid: Number(detailTid), grnline: Number(masterTid) }
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    await conn.close();
  }
}

// ── APPROVE ALL PENDING DETAIL ROWS ─────────────────────────────────────────
// STATUS: 1 (Pending) → 2 (Approved) for every pending row under this GRN.
// The DB trigger INV_UPDATE_STAT fires per-row and updates ITEM_STOCK each time.
export async function approveAllDetails(masterTid) {
  const conn = await getConnection();
  try {
    await conn.execute(
      `UPDATE GRNDETAILS
       SET STATUS = 2
       WHERE GRNLINE = :grnline
         AND STATUS  = 1`,
      { grnline: Number(masterTid) }
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    await conn.close();
  }
}

// ── DELETE ───────────────────────────────────────────────────────────────────
// Only allowed when all detail rows are still PENDING (STATUS = 1).
// Blocks delete if any row is already approved to protect stock integrity.
export async function deleteGRN(tid) {
  const conn       = await getConnection();
  const numericTid = Number(tid);
  try {
    // Guard: reject delete if any detail row is already approved
    const check = await conn.execute(
      `SELECT COUNT(*) AS CNT
       FROM GRNDETAILS
       WHERE GRNLINE = :grnline
         AND STATUS  = 2`,
      { grnline: numericTid },
      { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );

    if (check.rows[0].CNT > 0) {
      throw new Error(
        "Cannot delete: one or more detail rows are already approved and stock has been updated."
      );
    }

    // Safe to delete — all rows are still pending
    await conn.execute(
      `DELETE FROM GRNDETAILS WHERE GRNLINE = :grnline`,
      { grnline: numericTid }
    );
    await conn.execute(
      `DELETE FROM GRNHEADER WHERE TID = :tid`,
      { tid: numericTid }
    );

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    await conn.close();
  }
}