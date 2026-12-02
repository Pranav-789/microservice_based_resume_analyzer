import {db} from "../prisma/db";

export async function connectDB() {
    try {
        await db.connect();
        console.log("The database connection was successfull");
    } catch (error) {
        console.error("Database connection failed with error: ", error);
        throw error;
    }
}