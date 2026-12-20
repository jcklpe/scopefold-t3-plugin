import { foldEffect, unfoldEffect } from "@codemirror/language";
import type { Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

function visibleRows(view: EditorView) {
  const viewport = view.scrollDOM.getBoundingClientRect();
  const rows = new Map<number, { element: HTMLElement; rect: DOMRect }>();
  for (const element of view.contentDOM.querySelectorAll<HTMLElement>(".cm-line")) {
    const rect = element.getBoundingClientRect();
    if (rect.bottom > viewport.top && rect.top < viewport.bottom) {
      rows.set(view.posAtDOM(element), { element, rect });
    }
  }
  return rows;
}

const options = { duration: 150, easing: "ease-out" };

export function createEditorFoldAnimation() {
  let revision = 0;
  const running = new Set<Animation>();

  function cancel() {
    revision++;
    for (const animation of running) animation.cancel();
    running.clear();
  }

  function play(element: HTMLElement, frames: Keyframe[], remove?: () => void) {
    const animation = element.animate(frames, options);
    running.add(animation);
    const finish = () => {
      running.delete(animation);
      remove?.();
    };
    animation.onfinish = finish;
    animation.oncancel = finish;
  }

  function update(transactions: readonly Transaction[], view: EditorView) {
    const folding = transactions.some((transaction) =>
      transaction.effects.some((effect) => effect.is(foldEffect) || effect.is(unfoldEffect)),
    );
    const editing = transactions.some((transaction) => transaction.docChanged);
    if (folding || editing) cancel();
    const reducedMotion = view.dom.ownerDocument.defaultView?.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (!folding || editing || reducedMotion) {
      view.update(transactions);
      return;
    }

    const before = visibleRows(view);
    const copy = Array.from(before, ([position, row]) => ({
      position,
      rect: row.rect,
      element: row.element.cloneNode(true) as HTMLElement,
    }));
    const epoch = revision;
    view.update(transactions);
    view.requestMeasure({
      read: () => ({ after: visibleRows(view), origin: view.dom.getBoundingClientRect() }),
      write: ({ after, origin }) => {
        if (epoch !== revision) return;
        for (const [position, { element, rect }] of after) {
          const previous = before.get(position);
          const distance = previous ? previous.rect.top - rect.top : -rect.height * 0.45;
          if (Math.abs(distance) < 1) continue;
          play(element, [
            { transform: `translateY(${distance}px)`, opacity: previous ? 1 : 0 },
            { transform: "none", opacity: 1 },
          ]);
        }
        for (const { position, rect, element } of copy) {
          if (after.has(position)) continue;
          element.classList.add("scopefold-editor-leaving-row");
          element.inert = true;
          element.setAttribute("aria-hidden", "true");
          Object.assign(element.style, {
            left: `${rect.left - origin.left}px`,
            top: `${rect.top - origin.top}px`,
            width: `${rect.width}px`,
          });
          view.dom.append(element);
          play(
            element,
            [
              { transform: "none", opacity: 1 },
              { transform: `translateY(${-rect.height}px)`, opacity: 0 },
            ],
            () => element.remove(),
          );
        }
      },
    });
  }

  return { update, cancel };
}
