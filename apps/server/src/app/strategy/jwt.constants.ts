/**
 * The claims that make a token this API's token (#254).
 *
 * A signature proves *who* minted a token; it says nothing about *which service* the token is
 * for. Two services sharing `JWT_SECRET` — a plausible deployment mistake, and the reason the
 * issue names it — accept each other's tokens until the token names its audience. `iss` and `aud`
 * are signed claims, so a sibling service cannot forge them without the same secret, and a token
 * minted without them is refused rather than trusted.
 *
 * Constants rather than settings: they identify this API, not the deployment. A per-environment
 * value would make a token minted by staging valid in production, which is the same defect with
 * extra steps.
 */
export const JWT_ISSUER = 'book-space';
export const JWT_AUDIENCE = 'book-space-api';
