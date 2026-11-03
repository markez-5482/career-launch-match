// U.S. phone numbers: accept any common format, store one clean format.
// "555.867.5309", "(555) 867-5309", "+1 555 867 5309" → "(555) 867-5309"

/** Returns the number as "(555) 867-5309", or null if it isn't a 10-digit U.S. number. */
export function formatUsPhone(input) {
  let d = String(input || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  if (d.length !== 10 || /^[01]/.test(d)) return null; // U.S. area codes never start with 0 or 1
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

export const PHONE_MESSAGE = 'Enter a 10-digit U.S. phone number, like (555) 867-5309';
