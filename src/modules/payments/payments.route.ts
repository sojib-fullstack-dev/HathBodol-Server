import express, { Router } from "express";
import paymentsController from "./payments.controller.ts";

const paymentsRouter = Router();

paymentsRouter.use(express.urlencoded({ extended: false }));
paymentsRouter.post("/initiate", paymentsController.initiatePayment);
paymentsRouter.post("/callback/success", paymentsController.successCallback);
paymentsRouter.post("/callback/fail", paymentsController.failureCallback);
paymentsRouter.post("/callback/cancel", paymentsController.failureCallback);
paymentsRouter.post("/callback/ipn", paymentsController.ipnCallback);

export default paymentsRouter;
