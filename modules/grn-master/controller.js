import * as service from "./service.js";

// ── GET ALL ──────────────────────────────────────────────────────────────────
export async function getAll(req, res) {
  try {
    const data = await service.getAllGRN();
    res.json({ success: true, data });
  } catch (err) {
    console.error("[GRN] getAll error:", err.message);
    res.status(500).json({ success: false, message: err.message });
  }
}

// ── GET ONE ──────────────────────────────────────────────────────────────────
export async function getOne(req, res) {
  try {
    const tid = req.params.id;
    if (!tid || isNaN(Number(tid))) {
      return res.status(400).json({ success: false, message: "Invalid TID" });
    }

    const data = await service.getGRNById(tid);
    if (!data) {
      return res.status(404).json({ success: false, message: "GRN not found" });
    }

    res.json({ success: true, data });
  } catch (err) {
    console.error("[GRN] getOne error:", err.message);
    res.status(500).json({ success: false, message: err.message });
  }
}

// ── CREATE ───────────────────────────────────────────────────────────────────
export async function create(req, res) {
  try {
    const { master, details } = req.body;

    if (!master?.GRNDATE) {
      return res.status(400).json({ success: false, message: "GRNDATE is required" });
    }
    if (!Array.isArray(details) || details.length === 0) {
      return res.status(400).json({ success: false, message: "At least one detail item required" });
    }

    const tid = await service.createGRN(master, details);
    res.status(201).json({ success: true, tid });
  } catch (err) {
    console.error("[GRN] create error:", err.message);
    res.status(500).json({ success: false, message: err.message });
  }
}

// ── UPDATE ───────────────────────────────────────────────────────────────────
export async function update(req, res) {
  try {
    const tid = req.params.id;
    const { master, details } = req.body;

    if (!tid || isNaN(Number(tid))) {
      return res.status(400).json({ success: false, message: "Invalid TID" });
    }
    if (!master?.GRNDATE) {
      return res.status(400).json({ success: false, message: "GRNDATE is required" });
    }
    if (!Array.isArray(details) || details.length === 0) {
      return res.status(400).json({ success: false, message: "At least one detail item required" });
    }

    await service.updateGRN(tid, master, details);
    res.json({ success: true, message: "GRN updated successfully" });
  } catch (err) {
    console.error("[GRN] update error:", err.message);
    res.status(500).json({ success: false, message: err.message });
  }
}

// ── DELETE ───────────────────────────────────────────────────────────────────
export async function remove(req, res) {
  try {
    const tid = req.params.id;
    if (!tid || isNaN(Number(tid))) {
      return res.status(400).json({ success: false, message: "Invalid TID" });
    }

    await service.deleteGRN(tid);
    res.json({ success: true, message: "GRN deleted successfully" });
  } catch (err) {
    console.error("[GRN] delete error:", err.message);
    // deleteGRN throws a readable message when approved rows exist
    const status = err.message.startsWith("Cannot delete") ? 409 : 500;
    res.status(status).json({ success: false, message: err.message });
  }
}

// ── APPROVE ONE DETAIL ROW ───────────────────────────────────────────────────
// PATCH /grn/:id/details/:detailId/approve
// STATUS 1 (Pending) → 2 (Approved)
// DB trigger INV_UPDATE_STAT fires and updates ITEM_STOCK automatically
export async function approveOne(req, res) {
  try {
    const masterTid = req.params.id;
    const detailTid = req.params.detailId;

    if (!masterTid || isNaN(Number(masterTid))) {
      return res.status(400).json({ success: false, message: "Invalid GRN TID" });
    }
    if (!detailTid || isNaN(Number(detailTid))) {
      return res.status(400).json({ success: false, message: "Invalid detail TID" });
    }

    await service.approveDetail(masterTid, detailTid);
    res.json({ success: true, message: "Detail row approved and stock updated" });
  } catch (err) {
    console.error("[GRN] approveOne error:", err.message);
    res.status(500).json({ success: false, message: err.message });
  }
}

// ── APPROVE ALL PENDING DETAIL ROWS ─────────────────────────────────────────
// PATCH /grn/:id/approve-all
// All STATUS=1 rows under this GRN become STATUS=2
// DB trigger fires per-row — each item's stock updated individually
export async function approveAll(req, res) {
  try {
    const masterTid = req.params.id;

    if (!masterTid || isNaN(Number(masterTid))) {
      return res.status(400).json({ success: false, message: "Invalid GRN TID" });
    }

    await service.approveAllDetails(masterTid);
    res.json({ success: true, message: "All pending rows approved and stock updated" });
  } catch (err) {
    console.error("[GRN] approveAll error:", err.message);
    res.status(500).json({ success: false, message: err.message });
  }
}