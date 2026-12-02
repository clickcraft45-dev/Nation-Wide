import { validScheduleColumns } from './invoice-contents';

describe('validScheduleColumns', () => {
  it('keeps the order the office arranged, so the PDF prints in that order', () => {
    expect(validScheduleColumns(['fsc', 'awb', 'amount'])).toEqual([
      'fsc',
      'awb',
      'amount',
    ]);
  });

  it('drops unknown and repeated keys, and means "all" when nothing is left', () => {
    expect(validScheduleColumns(['pss', 'nope', 'pss'])).toEqual(['pss']);
    expect(validScheduleColumns(['nope'])).toBeNull();
    expect(validScheduleColumns([])).toBeNull();
  });
});
