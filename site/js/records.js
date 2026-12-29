/**
 * A practice bill for a real animal carries the number of the animal's record in its id, so the donor's phone can say
 * that the animal is real and the bill is not, without loading a list. Records from Taiwan's shelters (js/animals.js)
 * have a number; records from PetFinder.my's starter data (js/starter-pets.js) have a text of hexadecimal digits.
 */
export function recordOf(billId) {
  const m = /^bill-(?:tw(\d{4,7})|my([0-9a-f]{6,12}))-/.exec(billId);
  return m ? m[2] ?? Number(m[1]) : null;
}
export const isStarter = (record) => typeof record === 'string';
export const practiceId = (record, end) => `bill-${isStarter(record) ? 'my' : 'tw'}${record}-${end}`;
