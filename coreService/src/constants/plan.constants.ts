export const PLAN_CONFIG = {
    FREE: {
        creditLimit: 5,
        refreshIntervalDays: 1,
        costINR: 0
    },
    PLUS: {
        creditLimit: 50,
        refreshIntervalDays: 1,
        costINR: 10
    }
} as const;

export enum PLAN_TYPES {
    PLUS,
    FREE
}