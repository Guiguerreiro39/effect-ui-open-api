// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "@effect/vitest";
import { hasOpenModalDialog, isEditableTarget, isTopmostModalDialog } from "#shared/lib/keyboard";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("shared/lib/keyboard", { concurrent: false }, () => {
  describe("isEditableTarget", { concurrent: false }, () => {
    it("returns true for input, textarea, and select controls and false for non-editable or non-element targets", () => {
      const input = document.createElement("input");
      const searchInput = document.createElement("input");
      searchInput.type = "search";
      const textarea = document.createElement("textarea");
      const select = document.createElement("select");
      const button = document.createElement("button");
      const div = document.createElement("div");
      const anchor = document.createElement("a");
      anchor.href = "#top";

      document.body.append(input, searchInput, textarea, select, button, div, anchor);

      expect(isEditableTarget(input)).toBe(true);
      expect(isEditableTarget(searchInput)).toBe(true);
      expect(isEditableTarget(textarea)).toBe(true);
      expect(isEditableTarget(select)).toBe(true);

      expect(isEditableTarget(button)).toBe(false);
      expect(isEditableTarget(div)).toBe(false);
      expect(isEditableTarget(anchor)).toBe(false);
      expect(isEditableTarget(document.body)).toBe(false);
      expect(isEditableTarget(null)).toBe(false);
      expect(isEditableTarget(undefined)).toBe(false);
      expect(isEditableTarget(window)).toBe(false);
      expect(isEditableTarget(document)).toBe(false);
      expect(isEditableTarget(new EventTarget())).toBe(false);
    });

    it("handles contenteditable values, descendant nodes, nested false overrides, and ARIA text roles", () => {
      const bareEditable = document.createElement("div");
      bareEditable.setAttribute("contenteditable", "");

      const trueEditable = document.createElement("div");
      trueEditable.setAttribute("contenteditable", "true");
      const childSpan = document.createElement("span");
      const textNode = document.createTextNode("draft");
      childSpan.append(textNode);

      const nonEditableIsland = document.createElement("div");
      nonEditableIsland.setAttribute("contenteditable", "false");
      const islandChild = document.createElement("span");
      const reEnabled = document.createElement("span");
      reEnabled.setAttribute("contenteditable", "true");
      nonEditableIsland.append(islandChild, reEnabled);
      trueEditable.append(childSpan, nonEditableIsland);

      const plainTextOnly = document.createElement("div");
      plainTextOnly.setAttribute("contenteditable", "plaintext-only");

      const explicitFalse = document.createElement("div");
      explicitFalse.setAttribute("contenteditable", "false");

      const roleTextbox = document.createElement("div");
      roleTextbox.setAttribute("role", "textbox");
      const roleSearchbox = document.createElement("div");
      roleSearchbox.setAttribute("role", "searchbox");
      const roleCombobox = document.createElement("button");
      roleCombobox.setAttribute("role", "combobox");

      document.body.append(
        bareEditable,
        trueEditable,
        plainTextOnly,
        explicitFalse,
        roleTextbox,
        roleSearchbox,
        roleCombobox,
      );

      expect(isEditableTarget(bareEditable)).toBe(true);
      expect(isEditableTarget(trueEditable)).toBe(true);
      expect(isEditableTarget(childSpan)).toBe(true);
      expect(isEditableTarget(textNode)).toBe(true);
      expect(isEditableTarget(plainTextOnly)).toBe(true);
      expect(isEditableTarget(reEnabled)).toBe(true);

      expect(isEditableTarget(explicitFalse)).toBe(false);
      expect(isEditableTarget(nonEditableIsland)).toBe(false);
      expect(isEditableTarget(islandChild)).toBe(false);

      expect(isEditableTarget(roleTextbox)).toBe(true);
      expect(isEditableTarget(roleSearchbox)).toBe(true);
      expect(isEditableTarget(roleCombobox)).toBe(true);
    });

    it("evaluates real dispatched KeyboardEvent targets on editable vs non-editable controls", () => {
      const input = document.createElement("input");
      const button = document.createElement("button");
      const editor = document.createElement("div");
      editor.setAttribute("contenteditable", "true");
      const editorSpan = document.createElement("span");
      editor.append(editorSpan);
      document.body.append(input, button, editor);

      const seen: Array<boolean> = [];
      const onKeyDown = (event: KeyboardEvent) => {
        seen.push(isEditableTarget(event.target));
      };
      document.addEventListener("keydown", onKeyDown);
      try {
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "k", bubbles: true }));
        editorSpan.dispatchEvent(new KeyboardEvent("keydown", { key: "k", bubbles: true }));
        button.dispatchEvent(new KeyboardEvent("keydown", { key: "k", bubbles: true }));
      } finally {
        document.removeEventListener("keydown", onKeyDown);
      }

      expect(seen).toEqual([true, true, false]);
    });
  });

  describe("hasOpenModalDialog", { concurrent: false }, () => {
    it("detects open modal dialogs, alertdialogs, and open native dialog elements", () => {
      expect(hasOpenModalDialog()).toBe(false);

      const modalDialog = document.createElement("div");
      modalDialog.setAttribute("role", "dialog");
      modalDialog.setAttribute("aria-modal", "true");
      document.body.append(modalDialog);
      expect(hasOpenModalDialog()).toBe(true);

      modalDialog.remove();
      expect(hasOpenModalDialog()).toBe(false);

      const alertDialog = document.createElement("div");
      alertDialog.setAttribute("role", "alertdialog");
      alertDialog.setAttribute("aria-modal", "true");
      document.body.append(alertDialog);
      expect(hasOpenModalDialog()).toBe(true);

      alertDialog.remove();

      const bareRoleDialog = document.createElement("div");
      bareRoleDialog.setAttribute("role", "dialog");
      document.body.append(bareRoleDialog);
      expect(hasOpenModalDialog()).toBe(true);

      bareRoleDialog.remove();

      const nativeDialog = document.createElement("dialog");
      nativeDialog.setAttribute("open", "");
      document.body.append(nativeDialog);
      expect(hasOpenModalDialog()).toBe(true);
    });

    it("ignores non-modal toasts (aria-modal=false) and closed, hidden, or inert dialogs", () => {
      const toastDialog = document.createElement("div");
      toastDialog.setAttribute("role", "dialog");
      toastDialog.setAttribute("aria-modal", "false");

      const toastAlertDialog = document.createElement("div");
      toastAlertDialog.setAttribute("role", "alertdialog");
      toastAlertDialog.setAttribute("aria-modal", "false");

      const closedNativeDialog = document.createElement("dialog");
      closedNativeDialog.setAttribute("role", "dialog");

      const nonModalOpenNativeDialog = document.createElement("dialog");
      nonModalOpenNativeDialog.setAttribute("open", "");
      nonModalOpenNativeDialog.setAttribute("aria-modal", "false");

      const hiddenDialog = document.createElement("div");
      hiddenDialog.setAttribute("role", "dialog");
      hiddenDialog.setAttribute("aria-modal", "true");
      hiddenDialog.hidden = true;

      const hiddenAncestor = document.createElement("div");
      hiddenAncestor.hidden = true;
      const dialogInHiddenAncestor = document.createElement("div");
      dialogInHiddenAncestor.setAttribute("role", "dialog");
      dialogInHiddenAncestor.setAttribute("aria-modal", "true");
      hiddenAncestor.append(dialogInHiddenAncestor);

      const ariaHiddenDialog = document.createElement("div");
      ariaHiddenDialog.setAttribute("role", "dialog");
      ariaHiddenDialog.setAttribute("aria-hidden", "true");

      const ariaHiddenAncestor = document.createElement("div");
      ariaHiddenAncestor.setAttribute("aria-hidden", "true");
      const dialogInAriaHidden = document.createElement("div");
      dialogInAriaHidden.setAttribute("role", "alertdialog");
      ariaHiddenAncestor.append(dialogInAriaHidden);

      const dataStateClosed = document.createElement("div");
      dataStateClosed.setAttribute("role", "dialog");
      dataStateClosed.setAttribute("data-state", "closed");

      const keepMountedClosed = document.createElement("div");
      keepMountedClosed.setAttribute("role", "dialog");
      keepMountedClosed.setAttribute("aria-modal", "true");
      keepMountedClosed.setAttribute("data-closed", "");
      keepMountedClosed.setAttribute("inert", "");

      const displayNoneDialog = document.createElement("div");
      displayNoneDialog.setAttribute("role", "dialog");
      displayNoneDialog.style.display = "none";

      const displayNoneAncestor = document.createElement("div");
      displayNoneAncestor.style.display = "none";
      const dialogInDisplayNone = document.createElement("div");
      dialogInDisplayNone.setAttribute("role", "dialog");
      displayNoneAncestor.append(dialogInDisplayNone);

      const visibilityHiddenDialog = document.createElement("div");
      visibilityHiddenDialog.setAttribute("role", "dialog");
      visibilityHiddenDialog.style.visibility = "hidden";

      const visibilityHiddenAncestor = document.createElement("div");
      visibilityHiddenAncestor.style.visibility = "hidden";
      const dialogInVisibilityHidden = document.createElement("div");
      dialogInVisibilityHidden.setAttribute("role", "dialog");
      visibilityHiddenAncestor.append(dialogInVisibilityHidden);

      document.body.append(
        toastDialog,
        toastAlertDialog,
        closedNativeDialog,
        nonModalOpenNativeDialog,
        hiddenDialog,
        hiddenAncestor,
        ariaHiddenDialog,
        ariaHiddenAncestor,
        dataStateClosed,
        keepMountedClosed,
        displayNoneDialog,
        displayNoneAncestor,
        visibilityHiddenDialog,
        visibilityHiddenAncestor,
      );

      expect(hasOpenModalDialog()).toBe(false);
    });

    it("supports scoping modal checks to an explicit container root", () => {
      const containerA = document.createElement("section");
      const containerB = document.createElement("section");
      const dialog = document.createElement("div");
      dialog.setAttribute("role", "dialog");
      dialog.setAttribute("aria-modal", "true");
      containerB.append(dialog);
      document.body.append(containerA, containerB);

      expect(hasOpenModalDialog(containerA)).toBe(false);
      expect(hasOpenModalDialog(containerB)).toBe(true);
    });
  });

  describe("isTopmostModalDialog", { concurrent: false }, () => {
    it("returns false for null, undefined, non-dialog elements, and closed dialogs", () => {
      const regularDiv = document.createElement("div");
      const closedDialog = document.createElement("div");
      closedDialog.setAttribute("role", "dialog");
      closedDialog.setAttribute("data-state", "closed");
      document.body.append(regularDiv, closedDialog);

      expect(isTopmostModalDialog(null)).toBe(false);
      expect(isTopmostModalDialog(undefined)).toBe(false);
      expect(isTopmostModalDialog(regularDiv)).toBe(false);
      expect(isTopmostModalDialog(closedDialog)).toBe(false);
    });

    it("resolves topmost precedence across stacked sibling dialogs and alertdialogs", () => {
      const baseDialog = document.createElement("div");
      baseDialog.setAttribute("role", "dialog");
      baseDialog.setAttribute("aria-modal", "true");

      const confirmAlert = document.createElement("div");
      confirmAlert.setAttribute("role", "alertdialog");
      confirmAlert.setAttribute("aria-modal", "true");

      document.body.append(baseDialog, confirmAlert);

      expect(isTopmostModalDialog(baseDialog)).toBe(false);
      expect(isTopmostModalDialog(confirmAlert)).toBe(true);

      // Closing the top alertdialog (keepMounted style) restores topmost to baseDialog
      confirmAlert.setAttribute("data-closed", "");
      confirmAlert.setAttribute("inert", "");

      expect(isTopmostModalDialog(confirmAlert)).toBe(false);
      expect(isTopmostModalDialog(baseDialog)).toBe(true);
    });

    it("treats nested dialogs as higher precedence than their outer dialog ancestor", () => {
      const outerDialog = document.createElement("div");
      outerDialog.setAttribute("role", "dialog");
      outerDialog.setAttribute("aria-modal", "true");

      const innerAlert = document.createElement("div");
      innerAlert.setAttribute("role", "alertdialog");
      innerAlert.setAttribute("aria-modal", "true");

      outerDialog.append(innerAlert);
      document.body.append(outerDialog);

      expect(isTopmostModalDialog(outerDialog)).toBe(false);
      expect(isTopmostModalDialog(innerAlert)).toBe(true);

      innerAlert.hidden = true;
      expect(isTopmostModalDialog(innerAlert)).toBe(false);
      expect(isTopmostModalDialog(outerDialog)).toBe(true);
    });

    it("does not allow a non-modal toast (aria-modal=false) rendered later to steal topmost status", () => {
      const modalDialog = document.createElement("div");
      modalDialog.setAttribute("role", "dialog");
      modalDialog.setAttribute("aria-modal", "true");

      const toastOverlay = document.createElement("div");
      toastOverlay.setAttribute("role", "alertdialog");
      toastOverlay.setAttribute("aria-modal", "false");

      document.body.append(modalDialog, toastOverlay);

      expect(isTopmostModalDialog(modalDialog)).toBe(true);
      expect(isTopmostModalDialog(toastOverlay)).toBe(false);
    });

    it("respects explicit container root scoping when comparing stacked dialogs", () => {
      const containerA = document.createElement("section");
      const containerB = document.createElement("section");

      const dialogA = document.createElement("div");
      dialogA.setAttribute("role", "dialog");
      dialogA.setAttribute("aria-modal", "true");

      const dialogB = document.createElement("div");
      dialogB.setAttribute("role", "dialog");
      dialogB.setAttribute("aria-modal", "true");

      containerA.append(dialogA);
      containerB.append(dialogB);
      document.body.append(containerA, containerB);

      expect(isTopmostModalDialog(dialogA)).toBe(false);
      expect(isTopmostModalDialog(dialogB)).toBe(true);
      expect(isTopmostModalDialog(dialogA, containerA)).toBe(true);
    });
  });
});
