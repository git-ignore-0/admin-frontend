"use client";

import { useRef, type InputHTMLAttributes } from "react";

function selection(input: HTMLInputElement) {
  return {
    start: input.selectionStart ?? input.value.length,
    end: input.selectionEnd ?? input.value.length,
  };
}

function replacement(
  value: string,
  { start, end }: ReturnType<typeof selection>,
  inserted: string,
) {
  return value.slice(0, start) + inserted + value.slice(end);
}

type NumericInputHandlers = Pick<
  InputHTMLAttributes<HTMLInputElement>,
  "onKeyDown" | "onPaste" | "onCompositionStart" | "onCompositionEnd" | "onInput" | "onChange"
>;

export function useNumericInputHandlers({
  display,
  invalidCharacter = /\D/u,
  isValidValue,
  isValidPaste,
  normalizePaste,
  reportRejectedKeys,
  onValueChange,
  onRejectedEdit,
  rejected = false,
}: {
  display: string;
  invalidCharacter?: RegExp;
  isValidValue?: (value: string) => boolean;
  isValidPaste?: (value: string) => boolean;
  normalizePaste?: (value: string) => string;
  reportRejectedKeys?: boolean;
  onValueChange: (value: string) => void;
  onRejectedEdit?: () => void;
  rejected?: boolean;
}): NumericInputHandlers {
  const compositionSelection = useRef<ReturnType<typeof selection> | null>(null);

  function accepts(candidate: string, inserted = "") {
    return (
      !invalidCharacter.test(inserted) &&
      !invalidCharacter.test(candidate) &&
      (!candidate || isValidValue?.(candidate) !== false)
    );
  }

  function acceptsReplacement(input: HTMLInputElement, inserted: string) {
    return accepts(replacement(display, selection(input), inserted), inserted);
  }

  function restore(input: HTMLInputElement, { start, end }: ReturnType<typeof selection>) {
    if (input.value !== display) input.value = display;
    input.setSelectionRange(start, end);
  }

  function handleInput(input: HTMLInputElement, inserted?: string, fromPaste = false) {
    const composing = compositionSelection.current;
    const value = input.value;
    const normalized =
      fromPaste && (inserted === undefined || value === inserted)
        ? (normalizePaste?.(value) ?? value)
        : value;
    if (composing) {
      // The mobile keyboard can emit non-cancelable inputs while composing.
      // Keep the last accepted value until the entire composition commits.
      restore(input, composing);
    } else if (
      accepts(normalized, normalized === value ? inserted : normalized) &&
      (!fromPaste || inserted === undefined || isValidPaste?.(inserted) !== false)
    ) {
      if (normalized !== value) {
        input.value = normalized;
        input.setSelectionRange(normalized.length, normalized.length);
      }
      onValueChange(normalized);
    } else {
      const caret = Math.max(0, selection(input).start - (inserted?.length ?? 0));
      restore(input, { start: caret, end: caret });
      if (!rejected) onRejectedEdit?.();
    }
  }

  return {
    onKeyDown(event) {
      if (event.currentTarget.readOnly) return;
      if (
        rejected &&
        !display &&
        !event.nativeEvent.isComposing &&
        (event.key === "Backspace" || event.key === "Delete")
      )
        onValueChange("");
      if (
        event.key.length !== 1 ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.nativeEvent.isComposing ||
        compositionSelection.current
      )
        return;
      if (!acceptsReplacement(event.currentTarget, event.key)) {
        event.preventDefault();
        if (reportRejectedKeys && !rejected) onRejectedEdit?.();
      }
    },
    onPaste(event) {
      const input = event.currentTarget;
      if (input.readOnly) return;
      const pasted = event.clipboardData.getData("text/plain");
      if (!pasted) return;
      const range = selection(input);
      const normalized =
        range.start === 0 && range.end === display.length
          ? (normalizePaste?.(pasted) ?? pasted)
          : pasted;
      const candidate = replacement(display, range, normalized);
      if (isValidPaste?.(pasted) === false || !accepts(candidate, normalized)) {
        event.preventDefault();
        if (!rejected) onRejectedEdit?.();
      } else if (normalized !== pasted) {
        event.preventDefault();
        input.value = normalized;
        input.setSelectionRange(normalized.length, normalized.length);
        onValueChange(normalized);
      } else if (rejected && candidate === display) {
        onValueChange(display);
      }
    },
    onCompositionStart(event) {
      compositionSelection.current = selection(event.currentTarget);
    },
    onCompositionEnd(event) {
      const input = event.currentTarget;
      const prior = compositionSelection.current;
      compositionSelection.current = null;
      if (!prior) {
        if (event.data) handleInput(input, event.data);
        return;
      }
      const candidate = replacement(display, prior, event.data);
      if (event.data && accepts(candidate, event.data)) {
        if (input.value !== candidate) input.value = candidate;
        const caret = prior.start + event.data.length;
        input.setSelectionRange(caret, caret);
        onValueChange(candidate);
      } else {
        restore(input, prior);
        if (event.data && !rejected) onRejectedEdit?.();
      }
    },
    onInput(event) {
      // Validate the inserted text too: the input may already have removed line breaks.
      const inputEvent = event.nativeEvent instanceof InputEvent ? event.nativeEvent : undefined;
      handleInput(
        event.currentTarget,
        inputEvent?.data ?? undefined,
        inputEvent?.inputType === "insertFromPaste",
      );
    },
    onChange(event) {
      if (event.nativeEvent.type === "change") handleInput(event.currentTarget);
    },
  };
}
