import { PAGE, PAGE_HEADER } from "@nutmeg/shared";

// ログインしているかを聞く。サーバーに届かなければ null。
export const askMe = (): Promise<Response | null> => fetch("/auth/me", { headers: { [PAGE_HEADER]: PAGE } }).catch(() => null);
