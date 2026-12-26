import { indexAtOffset } from '../indexAtOffset';

/** A source line can wrap across several rows, so use its whole rendered height. */
export function trackLineHover(
  editor: HTMLElement,
  count: number,
  elementAt: (index: number) => Element | null | undefined,
  onChange: (index: number) => void
) {
  let current = -1;
  const update = (index: number) => {
    if (index === current) return;
    current = index;
    onChange(index);
  };
  const move = ({ clientY }: MouseEvent) => {
    const index = indexAtOffset(
      count,
      (i) => elementAt(i)?.getBoundingClientRect().top ?? Infinity,
      clientY
    );
    const row = index < 0 ? null : elementAt(index);
    update(row && clientY <= row.getBoundingClientRect().bottom ? index : -1);
  };
  const clear = () => update(-1);
  editor.addEventListener('mousemove', move);
  editor.addEventListener('mouseleave', clear);
  editor.addEventListener('scroll', clear);
  return () => {
    clear();
    editor.removeEventListener('mousemove', move);
    editor.removeEventListener('mouseleave', clear);
    editor.removeEventListener('scroll', clear);
  };
}
