import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { unavailableButtonProps } from './unavailableButton.ts';

/** 押下のイベントを作る。 */
function clickEvent(): Event {
  return new Event('click', { cancelable: true });
}

describe('unavailableButtonProps', () => {
  it('押せる場合は、処理を呼び、既定の動作を打ち消さない。', () => {
    let calls = 0;
    const props = unavailableButtonProps(false, () => {
      calls += 1;
    });
    const event = clickEvent();

    props.onClick(event);

    assert.equal(props['aria-disabled'], false);
    assert.equal(calls, 1);
    assert.equal(event.defaultPrevented, false);
  });

  it('押せない場合は、処理を呼ばず、既定の動作を打ち消す。', () => {
    let calls = 0;
    const props = unavailableButtonProps(true, () => {
      calls += 1;
    });
    const event = clickEvent();

    props.onClick(event);

    assert.equal(props['aria-disabled'], true);
    assert.equal(calls, 0);
    assert.equal(event.defaultPrevented, true);
  });

  it('処理を省いた場合も、押せない間はフォームの送信を打ち消す。', () => {
    const event = clickEvent();

    unavailableButtonProps(true).onClick(event);

    assert.equal(event.defaultPrevented, true);
  });
});
