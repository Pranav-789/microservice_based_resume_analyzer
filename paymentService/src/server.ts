import express from "express";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 8003;

app.use(express.json());

app.get('/payment-health', (req, res)=>{
    return res.status(200).json({
        message: "payment is service is healthy and running."
    });
});

app.listen(PORT, ()=>{
    console.log(`Server is up and running at PORT ${PORT}`);
});



