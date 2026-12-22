import { Router } from "express";

import usersRouter from "../modules/users/users.route.ts";
import sellersRouter from "../modules/sellers/sellers.route.ts";


const router= Router()



router.use('/users', usersRouter)
router.use('/sellers', sellersRouter)

export default router