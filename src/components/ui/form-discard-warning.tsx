"use client";

import React, { createContext, useContext, useState, useCallback, useId } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface FormDiscardContextType {
  registerForm: (id: string, isDirty: () => boolean, onDiscard: () => void) => void;
  unregisterForm: (id: string) => void;
  requestDiscard: (id: string, onConfirm?: () => void) => boolean;
}

const FormDiscardContext = createContext<FormDiscardContextType | null>(null);

export function FormDiscardProvider({ children }: { children: React.ReactNode }) {
  const [registry] = useState<Map<string, { isDirty: () => boolean; onDiscard: () => void }>>(
    () => new Map()
  );
  const [pendingPrompt, setPendingPrompt] = useState<{
    id: string;
    onConfirm: () => void;
  } | null>(null);

  const registerForm = useCallback((id: string, isDirty: () => boolean, onDiscard: () => void) => {
    registry.set(id, { isDirty, onDiscard });
  }, [registry]);

  const unregisterForm = useCallback((id: string) => {
    registry.delete(id);
  }, [registry]);

  const requestDiscard = useCallback((id: string, onConfirm?: () => void) => {
    const entry = registry.get(id);
    if (!entry) {
      if (onConfirm) onConfirm();
      return true; // No form registered or dirty check, safe to close
    }

    if (entry.isDirty()) {
      setPendingPrompt({
        id,
        onConfirm: () => {
          entry.onDiscard();
          if (onConfirm) onConfirm();
        },
      });
      return false; // Prevent immediate close, prompt shown
    }

    entry.onDiscard();
    if (onConfirm) onConfirm();
    return true; // Clean, allowed to close
  }, [registry]);

  return (
    <FormDiscardContext.Provider value={{ registerForm, unregisterForm, requestDiscard }}>
      {children}
      <AlertDialog
        open={!!pendingPrompt}
        onOpenChange={(open) => {
          if (!open) setPendingPrompt(null);
        }}
      >
        <AlertDialogContent className="w-[calc(100%-1.25rem)] max-w-[calc(100%-1.25rem)] sm:max-w-md rounded-2xl sm:rounded-xl p-4 sm:p-6 shadow-2xl z-[100]">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base sm:text-lg">Unsaved Changes</AlertDialogTitle>
            <AlertDialogDescription className="text-xs sm:text-sm text-muted-foreground">
              You have unsaved information filled in this form. If you close now, your filled information will be lost. Are you sure you want to discard your changes?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="pt-2 flex flex-row items-center justify-end gap-2">
            <AlertDialogCancel
              className="text-xs sm:text-sm h-8 sm:h-9"
              onClick={() => setPendingPrompt(null)}
            >
              Keep Editing
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90 text-xs sm:text-sm h-8 sm:h-9"
              onClick={() => {
                if (pendingPrompt) {
                  pendingPrompt.onConfirm();
                  setPendingPrompt(null);
                }
              }}
            >
              Discard Changes
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </FormDiscardContext.Provider>
  );
}

export function useFormDiscardContext() {
  return useContext(FormDiscardContext);
}

export function useFormDiscardGuard({
  isDirty,
  onDiscard,
  enabled = true,
}: {
  isDirty: boolean | (() => boolean);
  onDiscard: () => void;
  enabled?: boolean;
}) {
  const context = useContext(FormDiscardContext);
  const id = useId();

  const isDirtyFn = useCallback(() => {
    if (!enabled) return false;
    return typeof isDirty === "function" ? isDirty() : isDirty;
  }, [isDirty, enabled]);

  React.useEffect(() => {
    if (!context || !enabled) return;
    context.registerForm(id, isDirtyFn, onDiscard);
    return () => {
      context.unregisterForm(id);
    };
  }, [context, id, isDirtyFn, onDiscard, enabled]);

  const requestClose = useCallback((onConfirmClose?: () => void) => {
    if (!context || !enabled) {
      onDiscard();
      if (onConfirmClose) onConfirmClose();
      return true;
    }
    return context.requestDiscard(id, onConfirmClose);
  }, [context, id, enabled, onDiscard]);

  return { requestClose };
}
