const ALLOWED_TRANSITIONS = {
    OVERDUE: ['PROMISED', 'PAYMENT_PENDING', 'DISPUTED', 'ESCALATED', 'RESTRUCTURE'],
    PROMISED: ['PROMISED', 'PAYMENT_PENDING', 'DISPUTED', 'ESCALATED', 'RESTRUCTURE', 'OVERDUE'],
    PAYMENT_PENDING: ['PAYMENT_PENDING', 'PAID', 'OVERDUE', 'PROMISED', 'DISPUTED', 'ESCALATED'],
    PAID: [], // Terminal closed state
    DISPUTED: ['OVERDUE', 'RESTRUCTURE', 'ESCALATED'],
    ESCALATED: ['PROMISED', 'PAYMENT_PENDING', 'DISPUTED', 'RESTRUCTURE'],
    RESTRUCTURE: ['PROMISED', 'PAYMENT_PENDING', 'DISPUTED', 'ESCALATED'],
};
export function canTransitionCaseStatus(from, to, ctx) {
    if (from === 'PAID') {
        return { valid: false, reason: 'PAID is a terminal state and cannot be transitioned.' };
    }
    // Critical invariant: PAID can ONLY be reached via a verified HMAC gateway webhook
    if (to === 'PAID') {
        if (ctx.source !== 'VERIFIED_WEBHOOK' || ctx.hmacVerified !== true) {
            return {
                valid: false,
                reason: 'Case can ONLY become PAID via a verified HMAC-signed gateway webhook.',
            };
        }
        if (!['PAYMENT_PENDING', 'OVERDUE', 'PROMISED', 'ESCALATED', 'RESTRUCTURE'].includes(from)) {
            return { valid: false, reason: `Cannot settle directly from ${from}` };
        }
        return { valid: true };
    }
    const allowed = ALLOWED_TRANSITIONS[from] || [];
    if (!allowed.includes(to)) {
        return { valid: false, reason: `Invalid status transition from ${from} to ${to}` };
    }
    return { valid: true };
}
export function assertCaseTransition(from, to, ctx) {
    const res = canTransitionCaseStatus(from, to, ctx);
    if (!res.valid) {
        throw new Error(res.reason || `Transition ${from} -> ${to} rejected`);
    }
}
