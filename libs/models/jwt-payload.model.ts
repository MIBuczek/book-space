import {TUserRole} from './user.model';

interface JwtPayload {
  email: string;
  _id: string;
  role: TUserRole;
  /**
   * The user's session epoch (#254). Sign-out increments the stored value, so every token issued
   * before it stops matching and is refused. Optional because a token minted before the field
   * existed carries none; `validateUser` reads an absent value as `0` on both sides, so a deploy
   * does not sign everyone out — the first revocation does.
   */
  tokenVersion?: number;
  iat?: number;
  exp?: number;
}

export {JwtPayload};
