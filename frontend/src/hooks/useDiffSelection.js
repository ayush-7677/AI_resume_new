import * as React from "react";

/**
 * Keeps the diff viewer's version selection, comparison mode and layout in
 * sync with the available versions list without changing the caller's UI.
 */
export function useDiffSelection(versions = []) {
  const [fromVersionId, setFromVersionId] = React.useState("");
  const [toVersionId, setToVersionId] = React.useState("");
  const [mode, setMode] = React.useState("words");
  const [layout, setLayout] = React.useState("inline");

  React.useEffect(() => {
    if (!versions.length) return;
    setToVersionId((current) =>
      versions.some((version) => version.id === current) ? current : versions[0].id,
    );
    setFromVersionId((current) => {
      if (versions.some((version) => version.id === current)) return current;
      return versions[1]?.id || versions[0].id;
    });
  }, [versions]);

  const swap = React.useCallback(() => {
    setFromVersionId(toVersionId);
    setToVersionId(fromVersionId);
  }, [fromVersionId, toVersionId]);

  return {
    fromVersionId,
    setFromVersionId,
    toVersionId,
    setToVersionId,
    mode,
    setMode,
    layout,
    setLayout,
    swap,
  };
}
