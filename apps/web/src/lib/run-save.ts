interface Callbacks<T> {
  onSuccess?: (data: T) => void;
  onError?: (cause: unknown) => void;
  onSettled?: () => void;
}

/**
 * Runs a mutation with callbacks that always fire. The callbacks of `mutate()` are dropped when
 * the component goes away first, and here a saved change often removes the button that made it
 * (a removed row, a finished checklist), so its message would never show.
 */
export function runSave<T, V>(
  mutation: { mutateAsync: (v: V) => Promise<T> },
  value: V,
  { onSuccess, onError, onSettled }: Callbacks<T>,
): void {
  void mutation
    .mutateAsync(value)
    .then(onSuccess, onError)
    .finally(() => onSettled?.());
}
