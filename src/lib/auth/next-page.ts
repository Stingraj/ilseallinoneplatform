/** Where to go after signing in. Only pages of the studio, the phone app, invitations, and requests of apps for access are accepted, so a crafted link cannot send people elsewhere. */
export const safeNext = (next: string | null | undefined): string =>
  next && (/^\/studio(\/[\w\-/]*)?(\?[\w=&-]*)?$/.test(next) || /^\/oauth\/authorize\?[\w=&%.~+*-]*$/.test(next) || /^\/app(#[\w/-]*)?$/.test(next) || /^\/join\/[\w-]{20,100}$/.test(next)) ? next : '/studio';
