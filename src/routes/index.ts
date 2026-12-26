import { Router } from "express";

import usersRouter from "../modules/users/users.route.ts";
import adminRouter from "../modules/admin/admin.route.ts";
import categoriesRouter from "../modules/categories/categories.route.ts";
import sellersRouter from "../modules/sellers/sellers.route.ts";
import buyersRouter from "../modules/buyers/buyers.route.ts";
import listingsRouter from "../modules/listings/listings.route.ts";
import paymentsRouter from "../modules/payments/payments.route.ts";
import { chatRouter } from "../modules/chats/chats.route.ts";


const router= Router()



router.use('/users', usersRouter)
router.use('/admin', adminRouter)
router.use('/categories', categoriesRouter)
router.use('/sellers', sellersRouter)
router.use('/buyers', buyersRouter)
router.use('/listings', listingsRouter)
router.use('/payments', paymentsRouter)
router.use('/chats', chatRouter)

export default router