import express from "express";
import { getAll, getOne, create, update, remove } from "./controller.js";

const router = express.Router();

router.get("/",     getAll);   // GET  /grn
router.get("/:id",  getOne);   // GET  /grn/:id
router.post("/",    create);   // POST /grn
router.put("/:id",  update);   // PUT  /grn/:id
router.delete("/:id", remove); // DELETE /grn/:id

export default router;