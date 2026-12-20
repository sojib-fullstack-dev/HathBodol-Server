import { Router } from "express";

import usersRouter from "../modules/users/users.route.ts";


const router= Router()



router.use('/users', usersRouter)

export default router