import { HttpHeaders } from '@angular/common/http';

export const MYZAPPI_API = 'https://api.myzappiunofficial.com';
export const SESSION_URL = `${MYZAPPI_API}/session`;
export const SESSION_RENEWAL_URL = `${SESSION_URL}/renew`;
export const LOGOUT_URL = `${MYZAPPI_API}/logout`;

export function myzappiOptions(bearerToken: string | null | undefined) {
  return {
    headers: new HttpHeaders({
      'Content-Type': 'application/json',
      Authorization: bearerToken ?? ''
    }),
    withCredentials: true
  };
}
