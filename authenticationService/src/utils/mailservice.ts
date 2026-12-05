import nodemailer from "nodemailer";

function escapeHtml(str: string): string {
    return str
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

export const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
    },
});

export const sendVerificationEmail = async (
    to: string,
    username: string,
    token: string
) => {
    const verificationUrl =
        `${process.env.FRONTEND_URL}/verify-email?token=${encodeURIComponent(token)}`;

    try {
        const safeUsername = escapeHtml(username);
        const info = await transporter.sendMail({
            from: process.env.SMTP_USER,
            to,
            subject: "Verify your email address",
            text: `Hello ${safeUsername}, verify your email using this link: ${verificationUrl}`,
            html: `
                <h2>Hello ${safeUsername}!</h2>
                <p>Thanks for registering. Please verify your email address.</p>
                <a href="${verificationUrl}">Verify Email</a>
                <p>This link will expire in 24 hours.</p>
            `,
        });

        return info;
    } catch (error) {
        console.error("Error while sending verification email:", error);
        throw error;
    }
};

export const sendPasswordResetEmail = async (
    to: string,
    username: string,
    token: string
) => {
    const resetUrl =
        `${process.env.FRONTEND_URL}/reset-password?token=${encodeURIComponent(token)}`;

    try {
        const safeUsername = escapeHtml(username);
        const info = await transporter.sendMail({
            from: process.env.SMTP_USER,
            to,
            subject: "Reset your password",
            text: `Hello ${safeUsername}, reset your password using this link: ${resetUrl}`,
            html: `
                <h2>Hello ${safeUsername}!</h2>
                <p>We received a request to reset your password. Click the link below to set a new password:</p>
                <a href="${resetUrl}">Reset Password</a>
                <p>This link will expire in 15 minutes. If you didn't request this, you can safely ignore this email.</p>
            `,
        });

        return info;
    } catch (error) {
        console.error("Error while sending password reset email:", error);
        throw error;
    }
};