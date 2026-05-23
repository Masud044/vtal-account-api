import express from "express";
import {
  getAll,
  getOne,
  create,
  update,
  remove,
  approveOne,
  approveAll,
} from "./controller.js";

const router = express.Router();

router.get("/",       getAll);      // GET    /grn
router.get("/:id",    getOne);      // GET    /grn/:id
router.post("/",      create);      // POST   /grn
router.put("/:id",    update);      // PUT    /grn/:id
router.delete("/:id", remove);      // DELETE /grn/:id

// ── Approve routes ───────────────────────────────────────────────────────────
router.patch("/:id/details/:detailId/approve", approveOne);  // PATCH /grn/:id/details/:detailId/approve
router.patch("/:id/approve-all",               approveAll);  // PATCH /grn/:id/approve-all

export default router;