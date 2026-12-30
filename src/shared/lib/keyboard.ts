const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const EDITABLE_ROLES = new Set(["textbox", "searchbox", "combobox"]);
const MODAL_DIALOG_SELECTOR = '[role="dialog"], [role="alertdialog"], dialog[open]';

function resolveElement(target: EventTarget | null | undefined): Element | null {
  if (target === null || target === undefined || typeof target !== "object") {
    return null;
  }
  if (typeof Element !== "undefined" && target instanceof Element) {
    return target;
  }
  if (
    "parentElement" in target &&
    typeof Element !== "undefined" &&
    target.parentElement instanceof Element
  ) {
    return target.parentElement;
  }
  return null;
}

function isWithinContentEditable(element: Element): boolean {
  let current: Element | null = element;
  while (current !== null) {
    const attr = current.getAttribute("contenteditable");
    if (attr !== null) {
      const normalized = attr.trim().toLowerCase();
      if (normalized === "false") {
        return false;
      }
      if (normalized === "" || normalized === "true" || normalized === "plaintext-only") {
        return true;
      }
    }
    if (typeof HTMLElement !== "undefined" && current instanceof HTMLElement) {
      if (current.isContentEditable) {
        return true;
      }
    }
    current = current.parentElement;
  }
  return false;
}

function hasEditableRole(element: Element): boolean {
  let current: Element | null = element;
  while (current !== null) {
    const role = current.getAttribute("role")?.trim().toLowerCase();
    if (role !== undefined && EDITABLE_ROLES.has(role)) {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

/**
 * Returns `true` when an event target resides inside an editable DOM control
 * so global keyboard shortcuts can avoid hijacking text entry or selection.
 */
export function isEditableTarget(target: EventTarget | null | undefined): boolean {
  const element = resolveElement(target);
  if (element === null) {
    return false;
  }
  if (EDITABLE_TAGS.has(element.tagName.toUpperCase())) {
    return true;
  }
  if (hasEditableRole(element)) {
    return true;
  }
  return isWithinContentEditable(element);
}

function getStyle(element: Element): CSSStyleDeclaration | null {
  const view =
    element.ownerDocument?.defaultView ?? (typeof window !== "undefined" ? window : null);
  return view?.getComputedStyle(element) ?? null;
}

function isElementDisplayed(element: Element): boolean {
  let current: Element | null = element;
  let visibilityResolved = false;

  while (current !== null) {
    if (
      current.hasAttribute("hidden") ||
      current.hasAttribute("inert") ||
      current.getAttribute("aria-hidden")?.trim().toLowerCase() === "true"
    ) {
      return false;
    }

    const inlineStyle =
      typeof HTMLElement !== "undefined" && current instanceof HTMLElement ? current.style : null;
    const computedStyle = getStyle(current);

    const display = (computedStyle?.display || inlineStyle?.display || "").trim().toLowerCase();
    if (display === "none") {
      return false;
    }

    if (!visibilityResolved) {
      const inlineVisibility = inlineStyle?.visibility.trim().toLowerCase() ?? "";
      const computedVisibility = (computedStyle?.visibility || "").trim().toLowerCase();
      if (
        inlineVisibility === "hidden" ||
        inlineVisibility === "collapse" ||
        computedVisibility === "hidden" ||
        computedVisibility === "collapse"
      ) {
        return false;
      }
      if (inlineVisibility === "visible") {
        visibilityResolved = true;
      }
    }

    current = current.parentElement;
  }

  return true;
}

function matchesModalPseudo(element: Element): boolean {
  try {
    return element.matches(":modal");
  } catch {
    return false;
  }
}

function isOpenModalDialogElement(element: Element): boolean {
  const ariaModal = element.getAttribute("aria-modal")?.trim().toLowerCase();
  if (ariaModal === "false") {
    return false;
  }
  const isNativeDialog = element.tagName.toUpperCase() === "DIALOG";
  if (isNativeDialog && !element.hasAttribute("open")) {
    return false;
  }
  const isModal = ariaModal === "true" || (isNativeDialog && matchesModalPseudo(element));
  if (!isModal) {
    return false;
  }
  if (
    element.hasAttribute("data-closed") ||
    element.getAttribute("data-open")?.trim().toLowerCase() === "false"
  ) {
    return false;
  }
  return isElementDisplayed(element);
}

function getOpenModalDialogs(root?: Document | Element): Array<Element> {
  const scope = root ?? (typeof document !== "undefined" ? document : null);
  if (scope === null) {
    return [];
  }
  const candidates: Array<Element> = [];
  if (
    typeof Element !== "undefined" &&
    scope instanceof Element &&
    scope.matches(MODAL_DIALOG_SELECTOR)
  ) {
    candidates.push(scope);
  }
  for (const candidate of scope.querySelectorAll(MODAL_DIALOG_SELECTOR)) {
    candidates.push(candidate);
  }
  return candidates.filter(isOpenModalDialogElement);
}

/**
 * Returns `true` when at least one visible, open modal dialog (`role="dialog"` /
 * `role="alertdialog"` with `aria-modal="true"`, or native `<dialog open>`
 * matching `:modal` or `aria-modal="true"`) is present within `root` (defaults
 * to `document`). Non-modal overlays such as Popover, DatePicker, Toast, or
 * plain `<dialog open>` are ignored.
 */
export function hasOpenModalDialog(root?: Document | Element): boolean {
  return getOpenModalDialogs(root).length > 0;
}

/**
 * Returns `true` when `dialog` is the topmost (last in DOM tree order) visible,
 * open modal dialog within `root` (defaults to `dialog.ownerDocument` / `document`).
 */
export function isTopmostModalDialog(
  dialog: Element | null | undefined,
  root?: Document | Element,
): boolean {
  if (dialog === null || dialog === undefined) {
    return false;
  }
  const scope = root ?? dialog.ownerDocument ?? undefined;
  const openDialogs = getOpenModalDialogs(scope);
  const topmost = openDialogs.at(-1);
  return topmost !== undefined && topmost === dialog;
}

/**
 * Returns `true` when any browser navigation modifier (`Meta`, `Ctrl`, or `Alt`)
 * is active so `ArrowLeft`/`ArrowRight`/`Home`/`End` handlers do not hijack
 * browser history or OS shortcuts. Keeps `Shift` distinct.
 */
export function hasNavigationModifier(
  event: Pick<KeyboardEvent, "metaKey" | "ctrlKey" | "altKey">,
): boolean {
  return event.metaKey || event.ctrlKey || event.altKey;
}
