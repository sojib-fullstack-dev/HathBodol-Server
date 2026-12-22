import { Router } from "express";

import usersRouter from "../modules/users/users.route.ts";
import adminRouter from "../modules/admin/admin.route.ts";


const router= Router()



router.use('/users', usersRouter)
router.use('/admin', adminRouter)

export default router