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
          TO_CHAR(h.GRNDATE, 'YYYY-MM-DD') AS GRNDATE,
          h.CHALLANNO,
          h.PONO,
          h.USERID,
          h.STATUS,
          COUNT(d.TID) AS TOTAL_ITEMS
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
    // Master — GRNHEADER.TID
    const master = await conn.execute(
      `SELECT
          TID,
          GRNNO,
          TO_CHAR(GRNDATE, 'YYYY-MM-DD') AS GRNDATE,
          CHALLANNO,
          PONO,
          USERID,
          STATUS
       FROM GRNHEADER
       WHERE TID = :tid`,
      { tid: numericTid },
      { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );

    if (master.rows.length === 0) return null;

    // Details — GRNDETAILS.GRNLINE = GRNHEADER.TID (FK)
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

    return {
      master:  master.rows[0],
      details: details.rows,
    };
  } finally {
    await conn.close();
  }
}

// ── CREATE ───────────────────────────────────────────────────────────────────
export async function createGRN(master, details) {
  const conn = await getConnection();

  try {
    // 1. Insert master → get new TID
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

    // 2. Insert details — GRNLINE = GRNHEADER.TID (FK)
    //    GRNDETAILS.TID is auto by trigger — do NOT insert it
    for (const item of details) {
      await conn.execute(
        `INSERT INTO GRNDETAILS
            (
              GRNLINE,
              ITEMID,
              REVQTY,
              STOREID,
              COST,
              PONO,
              ITEMTYPE,
              UNIT_PRICE,
              SELLING_UNIT_PRICE,
              UOM,
              REVTYPE,
              STORERECVTYPE,
              CHALLAN_NO,
              GRNDATE,
              STATUS
            )
         VALUES
            (
              :grnline,
              :itemid,
              :revqty,
              :storeid,
              :cost,
              :pono,
              :itemtype,
              :unit_price,
              :selling_unit_price,
              :uom,
              :revtype,
              :storerecvtype,
              :challan_no,
              TO_DATE(:grndate, 'YYYY-MM-DD'),
              1
            )`,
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
export async function updateGRN(tid, master, details) {
  const conn       = await getConnection();
  const numericTid = Number(tid);

  try {
    // 1. Update master header
    await conn.execute(
      `UPDATE GRNHEADER
       SET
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

    // 2. Delete existing details by FK (GRNLINE = GRNHEADER.TID)
    await conn.execute(
      `DELETE FROM GRNDETAILS WHERE GRNLINE = :grnline`,
      { grnline: numericTid }
    );

    // 3. Re-insert all details fresh
    for (const item of details) {
      await conn.execute(
        `INSERT INTO GRNDETAILS
            (
              GRNLINE,
              ITEMID,
              REVQTY,
              STOREID,
              COST,
              PONO,
              ITEMTYPE,
              UNIT_PRICE,
              SELLING_UNIT_PRICE,
              UOM,
              REVTYPE,
              STORERECVTYPE,
              CHALLAN_NO,
              GRNDATE,
              STATUS
            )
         VALUES
            (
              :grnline,
              :itemid,
              :revqty,
              :storeid,
              :cost,
              :pono,
              :itemtype,
              :unit_price,
              :selling_unit_price,
              :uom,
              :revtype,
              :storerecvtype,
              :challan_no,
              TO_DATE(:grndate, 'YYYY-MM-DD'),
              1
            )`,
        {
          grnline:            numericTid,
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
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    await conn.close();
  }
}

// ── DELETE ───────────────────────────────────────────────────────────────────
export async function deleteGRN(tid) {
  const conn       = await getConnection();
  const numericTid = Number(tid);

  try {
    // Delete details first (FK: GRNLINE = GRNHEADER.TID)
    await conn.execute(
      `DELETE FROM GRNDETAILS WHERE GRNLINE = :grnline`,
      { grnline: numericTid }
    );

    // Then delete master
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