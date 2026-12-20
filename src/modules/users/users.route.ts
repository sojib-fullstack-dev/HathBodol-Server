import { Router, type Request, type Response } from "express";
import usersController from "./users.controller.ts";


export const usersRouter= Router()

  usersRouter.get('/', usersController.getAllUsers )
  
  export default usersRouter