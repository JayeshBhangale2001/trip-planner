/** Expand converter skeleton labels into native text elements, retaining editable bindings. */
export function normalize(skeletons) {
  const base = (id, i) => ({
    id,
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    seed: i + 1,
    angle: 0,
    strokeColor: "#37352f",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 1,
    strokeStyle: "solid",
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: null,
    boundElements: [],
    updated: 1,
    link: null,
    locked: false,
  });
  const elements = skeletons.map((s, i) => {
    const { label, start, end, ...rest } = s;
    const points = s.points ?? [
      [0, 0],
      [s.width ?? 100, s.height ?? 0],
    ];
    return {
      ...base(s.id ?? "element-" + i, i),
      ...rest,
      width: Number.isFinite(s.width)
        ? s.width
        : s.type === "text"
          ? Math.max(
              20,
              Math.max(
                ...String(s.text ?? "")
                  .split("\n")
                  .map((l) => l.length),
              ) *
                (s.fontSize ?? 20) *
                0.62,
            )
          : 100,
      height: Number.isFinite(s.height)
        ? s.height
        : s.type === "text"
          ? String(s.text ?? "").split("\n").length * (s.fontSize ?? 20) * 1.25
          : 50,
      ...(["arrow", "line"].includes(s.type)
        ? {
            points,
            width:
              Math.max(...points.map((p) => p[0])) -
              Math.min(...points.map((p) => p[0])),
            height:
              Math.max(...points.map((p) => p[1])) -
              Math.min(...points.map((p) => p[1])),
            startBinding: start?.id
              ? { elementId: start.id, focus: 0, gap: 1 }
              : null,
            endBinding: end?.id
              ? { elementId: end.id, focus: 0, gap: 1 }
              : null,
            startArrowhead: null,
            endArrowhead: s.type === "arrow" ? "arrow" : null,
          }
        : {}),
      ...(s.type === "text"
        ? {
            text: s.text ?? "",
            originalText: s.text ?? "",
            fontSize: s.fontSize ?? 20,
            fontFamily: 2,
            textAlign: "left",
            verticalAlign: "top",
            containerId: null,
            autoResize: true,
            lineHeight: 1.25,
            baseline: 18,
          }
        : {}),
    };
  });
  for (let i = 0; i < skeletons.length; i++) {
    const s = skeletons[i],
      container = elements[i];
    if (s.label?.text) {
      const fontSize = s.label.fontSize ?? 20,
        text = s.label.text,
        height = fontSize * 1.25 * text.split("\n").length,
        width = Math.min(
          Math.max(20, text.length * fontSize * 0.55),
          Math.max(20, container.width - 12),
        );
      const id = container.id + "-label";
      container.boundElements.push({ id, type: "text" });
      elements.push({
        ...base(id, i + 1000),
        type: "text",
        x: container.x + (container.width - width) / 2,
        y: container.y + (container.height - height) / 2,
        width,
        height,
        text,
        originalText: text,
        fontSize,
        fontFamily: 2,
        textAlign: "center",
        verticalAlign: "middle",
        containerId: container.id,
        autoResize: true,
        lineHeight: 1.25,
        baseline: fontSize * 0.9,
      });
    }
  }
  for (const e of elements)
    if (e.type === "arrow")
      for (const b of [e.startBinding, e.endBinding]) {
        const target = elements.find((x) => x.id === b?.elementId);
        if (target) target.boundElements.push({ id: e.id, type: "arrow" });
      }
  return elements;
}
