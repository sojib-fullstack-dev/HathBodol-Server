
import { userCollectionName, type User } from "./users.model.ts";


const loadAllUsers = async (): Promise<User[]> =>{
    const usersCollection = userCollectionName.find();
      return usersCollection.toArray();
} 
export default {
  loadAllUsers,
}