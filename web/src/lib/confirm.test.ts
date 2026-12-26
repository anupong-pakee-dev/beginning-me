import { describe, expect, it } from 'vitest';
import { answerConfirm, askConfirm, currentConfirm } from './confirm';

const q = { title: 'Delete?', message: 'Lunch', confirmLabel: 'Delete' };

describe('askConfirm', () => {
  it('resolves with the answer and clears the question', async () => {
    const yes = askConfirm(q);
    expect(currentConfirm()).toMatchObject(q);
    answerConfirm(true);
    expect(await yes).toBe(true);
    expect(currentConfirm()).toBeNull();

    const no = askConfirm(q);
    answerConfirm(false);
    expect(await no).toBe(false);
  });

  it('answers no to a question replaced by a newer one', async () => {
    const first = askConfirm(q);
    const second = askConfirm({ ...q, title: 'Second' });
    expect(await first).toBe(false);
    expect(currentConfirm()?.title).toBe('Second');
    answerConfirm(true);
    expect(await second).toBe(true);
  });

  it('ignores an answer when nothing was asked', () => {
    expect(() => answerConfirm(true)).not.toThrow();
  });
});
