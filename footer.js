/* footer.js
 *
 * Hovering a client or collaborator shows what the work was, in the empty
 * space beside the columns.
 *
 * The note has a reserved place rather than appearing inline, so nothing in
 * the footer moves when it fills. Keyboard focus does the same thing as hover,
 * which is why the names are focusable.
 */
(function () {
  'use strict';

  var cols = document.querySelector('.cols');
  var note = document.querySelector('.col-note');
  if (!cols || !note) return;

  var items = Array.prototype.slice.call(cols.querySelectorAll('li[data-role]'));
  if (!items.length) return;

  var current = null;

  function show(el) {
    if (el === current) return;
    current = el;
    items.forEach(function (li) { li.classList.toggle('is-lit', li === el); });
    note.textContent = el ? el.getAttribute('data-role') : '';
    note.classList.toggle('is-on', !!el);
  }

  items.forEach(function (li) {
    li.addEventListener('pointerenter', function () { show(li); });

    /* A collaborator's name is a link, so it is already focusable and the
       focus belongs to the anchor. Only the plain names need a tabindex of
       their own, or the tab order ends up with two stops for one row. */
    var link = li.querySelector('a');
    var target = link || li;
    if (!link) li.tabIndex = 0;

    target.addEventListener('focus', function () { show(li); });
    target.addEventListener('blur', function () { show(null); });
  });

  cols.addEventListener('pointerleave', function () { show(null); });
})();
