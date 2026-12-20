import type { Request, Response } from "express";
import usersService from "./users.service.ts";


export const getAllUsers= async (req: Request, res: Response)=>{
   const users= await usersService.loadAllUsers()
  res.send(users)
}


export default {
   getAllUsers,
}