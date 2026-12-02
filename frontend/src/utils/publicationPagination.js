// Match the backend contract: limit 1–50 and a maximum offset of 100000.
export function nextPublicationPage(currentPage, limit, { more = false, dirty = false } = {}) {
  if (!Number.isSafeInteger(currentPage) || currentPage < 0 || !Number.isInteger(limit) || limit < 1 || limit > 50) return null;
  const page = more && !dirty ? currentPage + 1 : 1;
  const offset = (page - 1) * limit;
  return Number.isSafeInteger(page) && Number.isSafeInteger(offset) && offset <= 100000 ? page : null;
}
