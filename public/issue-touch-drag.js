const edgeSize = 42;
const dragThreshold = 6;

function edgeScroll(position, start, end) {
  const distance = Math.min(edgeSize, (end - start) / 3);
  if (distance <= 0 || position < start - distance || position > end + distance) return 0;
  if (position < start + distance) return -Math.min(14, Math.ceil((start + distance - position) / 3));
  if (position > end - distance) return Math.min(14, Math.ceil((position - end + distance) / 3));
  return 0;
}

export function connectIssueTouchDrag(host, { start, target, finish }) {
  let gesture;
  let frame;
  let suppressClickUntil = 0;

  function stop(commit) {
    if (!gesture) return false;
    const previous = gesture;
    gesture = undefined;
    cancelAnimationFrame(frame);
    if (host.hasPointerCapture(previous.id)) host.releasePointerCapture(previous.id);
    if (previous.active) {
      previous.card.classList.remove('touch-dragging');
      suppressClickUntil = performance.now() + 450;
      finish(commit ? target(document.elementFromPoint(previous.x, previous.y), previous.y) : null);
    }
    return previous.active;
  }

  function tick() {
    if (!gesture?.active) return;
    const { board, x, y } = gesture;
    if (!board.isConnected) return stop(false);
    const rect = board.getBoundingClientRect();
    board.scrollLeft += edgeScroll(x, Math.max(0, rect.left), Math.min(innerWidth, rect.right));
    const boardTop = board.scrollTop;
    board.scrollTop += edgeScroll(y, Math.max(0, rect.top), Math.min(innerHeight, rect.bottom));
    const vertical = edgeScroll(y, 0, innerHeight);
    if (vertical && boardTop === board.scrollTop) {
      const scrollTop = host.scrollTop;
      host.scrollTop += vertical;
      if (host.scrollTop === scrollTop) window.scrollBy(0, vertical);
    }
    target(document.elementFromPoint(x, y), y);
    frame = requestAnimationFrame(tick);
  }

  host.addEventListener('pointerdown', event => {
    const handle = event.target.closest('[data-issue-touch-handle]');
    const board = handle?.closest('#issue-results .board');
    if (!board || gesture || !event.isPrimary || !['touch', 'pen'].includes(event.pointerType)) return;
    suppressClickUntil = 0;
    const card = handle.closest('.board-item');
    gesture = { card, board, id: event.pointerId, x: event.clientX, y: event.clientY,
      startX: event.clientX, startY: event.clientY, issueId: handle.dataset.id, active: false };
  });
  host.addEventListener('pointermove', event => {
    if (event.pointerId !== gesture?.id) return;
    gesture.x = event.clientX;
    gesture.y = event.clientY;
    if (gesture.active || Math.hypot(gesture.x - gesture.startX, gesture.y - gesture.startY) < dragThreshold) return;
    if (!gesture.card.isConnected || !start(gesture.issueId)) return stop(false);
    gesture.active = true;
    host.setPointerCapture(event.pointerId);
    gesture.card.classList.add('touch-dragging');
    tick();
  });
  for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    host.addEventListener(eventName, event => {
      if (event.pointerId !== gesture?.id) return;
      if (eventName === 'lostpointercapture' && event.target !== host) return;
      if (eventName === 'pointerup') {
        gesture.x = event.clientX;
        gesture.y = event.clientY;
      }
      stop(eventName === 'pointerup' && gesture.board.isConnected);
    });
  }
  host.addEventListener('click', event => {
    if (performance.now() >= suppressClickUntil || event.target !== host && !event.target.closest('[data-issue-touch-handle]')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    suppressClickUntil = 0;
  }, true);
  window.addEventListener('blur', () => stop(false));
  return () => stop(false);
}
