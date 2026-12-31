import React, { useDeferredValue, useEffect, useMemo, useState } from "react";
import { DraftingCompass, FileDown, Loader2 } from "lucide-react";
import { triggerTextFileDownload } from "../../utils/download";
import { drawingClient } from "../../utils/cad/drawingClient";
import { SCALES, finishSheets, type DrawingOptions, type DrawingRequest } from "../../utils/cad/layout";
import { sheetsToDxf } from "../../utils/cad/dxf";
import { PAPERS, scaleLabel, type DimHead, type PaperId, type ProjectionAngle } from "../../utils/cad/sheet";
import { Check, Choice, HEADING, More, StudioShell, TitleForm } from "./StudioShell";
import { SheetCanvas } from "./ZoomCanvas";
import { downloadPdf, fileBase, useBuild, useDownload, useStored, useTitle } from "./studioState";

interface Setup {
  paper: PaperId;
  angle: ProjectionAngle;
  head: DimHead;
  hidden: boolean;
  section: boolean;
}
const SETUP: Setup = { paper: "A3", angle: "first", head: "tick", hidden: true, section: true };
const WORDS = {
  working: "Đang dàn bản vẽ",
  failed: "Chưa dàn được bản vẽ",
  stopped: "Bộ bản vẽ chưa xong nên chưa tải được.",
  retry: "Dàn lại",
};

interface Props {
  request: DrawingRequest;
  projectName: string;
  darkStudio: boolean;
  onBack: () => void;
  onClose: () => void;
}

export function CadDrawingStudio({ request, projectName, darkStudio, onBack, onClose }: Props) {
  const [setup, set] = useStored<Setup>("setup", SETUP, (s) => s.paper in PAPERS);
  const [scales, setScales] = useState<Record<string, number>>({});
  const [title, setTitle] = useTitle(projectName, "BV");
  const [notes, setNotes] = useState("");
  const [activeId, setActiveId] = useState("");
  const { saving, notice, save } = useDownload();

  // Ghi chú chiếm chỗ trên tờ nên phải dàn lại; chờ gõ xong rồi mới dàn
  useEffect(() => {
    const t = window.setTimeout(() => setNotes(title.notes), 600);
    return () => window.clearTimeout(t);
  }, [title.notes]);

  const { paper, angle, hidden, section, head } = setup;
  const options = useMemo<DrawingOptions>(
    () => ({ paper, angle, head: "tick", hidden, section, scales, creaseDeg: 15, info: { ...title, notes } }),
    // Các chữ khác trong khung tên không ảnh hưởng tới cách dàn hình, xem finishSheets
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [paper, angle, hidden, section, scales, notes]
  );
  const { work, result: bodies, stop, retry } = useBuild(() => drawingClient(request), options);

  const shownTitle = useDeferredValue(title);
  const sheets = useMemo(() => finishSheets(bodies ?? [], { info: shownTitle, angle }), [bodies, shownTitle, angle]);
  const active = sheets.find((s) => s.id === activeId) ?? sheets[0];
  const items = useMemo(
    () =>
      sheets.map((s) => ({
        id: s.id,
        title: s.title,
        sub: s.number + (s.scale > 0 ? ` · TL ${scaleLabel(s.scale)}` : ""),
        warn: s.warnings.length > 0,
      })),
    [sheets]
  );

  const download = (kind: "dxf" | "pdf") =>
    save(kind, async () => {
      const ready = finishSheets(bodies!, { info: title, angle });
      const name = `${fileBase(title.project, "Ban_ve")}_BVKT_${paper}.${kind}`;
      if (kind === "dxf") triggerTextFileDownload(sheetsToDxf(ready, head), name, "application/dxf");
      else await downloadPdf(ready, head, name);
      return `Đã tải ${name} (${ready.length} tờ ${paper}).`;
    });
  const canSave = work.state === "ready" && sheets.length > 0 && !saving;

  return (
    <StudioShell
      name="Bản vẽ AutoCAD"
      count={sheets.length > 0 ? `${sheets.length} tờ ${paper}` : ""}
      darkStudio={darkStudio}
      items={items}
      itemsLabel="Các tờ bản vẽ"
      activeId={active?.id ?? ""}
      onPick={setActiveId}
      actions={
        <>
          <button type="button" disabled={!canSave} onClick={() => download("pdf")} className="btn btn-line" title="Mỗi tờ một trang, in đúng khổ giấy và đúng tỷ lệ">
            {saving === "pdf" ? <Loader2 className="animate-spin" /> : <FileDown />}
            Tải PDF
          </button>
          <button type="button" disabled={!canSave} onClick={() => download("dxf")} className="btn btn-main" title="Mở được bằng AutoCAD 2000 trở lên, mỗi tờ một layout">
            {saving === "dxf" ? <Loader2 className="animate-spin" /> : <DraftingCompass />}
            Tải DXF<span className="max-sm:hidden">(AutoCAD)</span>
          </button>
        </>
      }
      notice={notice}
      warnings={active?.warnings ?? []}
      work={work}
      words={WORDS}
      onStop={stop}
      onRetry={retry}
      panelLabel="Thiết lập bản vẽ"
      panel={
        <>
          <Choice label="Khổ giấy" value={paper} options={(Object.keys(PAPERS) as PaperId[]).map((p) => [p, p])} onChange={(v) => set("paper", v)} />
          <label className="block space-y-1.5">
            <span className={`block ${HEADING}`}>Tỷ lệ của tờ đang xem</span>
            <select
              className="field"
              disabled={!active || active.scale <= 0}
              value={active ? (scales[active.id] ?? "") : ""}
              onChange={(e) => {
                const id = active!.id;
                const value = Number(e.target.value);
                setScales(({ [id]: _, ...rest }) => (value ? { ...rest, [id]: value } : rest));
              }}
            >
              <option value="">Tự chọn{active && active.scale > 0 && !scales[active.id] ? ` (đang là ${scaleLabel(active.scale)})` : ""}</option>
              {SCALES.map((s) => (
                <option key={s} value={s}>{scaleLabel(s)}</option>
              ))}
            </select>
          </label>
          <div className="space-y-2.5">
            <Check label="Vẽ nét khuất" hint="Cạnh nằm phía sau hiện bằng nét đứt" checked={hidden} onChange={(v) => set("hidden", v)} />
            <Check label="Thêm mặt cắt A-A" hint="Cho khối rỗng: thấy bề dày ván và khung bên trong" checked={section} onChange={(v) => set("section", v)} />
          </div>
          <TitleForm title={title} onChange={(patch) => setTitle((t) => ({ ...t, ...patch }))} />
          <More>
            <Choice label="Cách xếp hình chiếu" value={angle} options={[["first", "Góc 1 (Việt Nam)"], ["third", "Góc 3 (Mỹ)"]]} onChange={(v) => set("angle", v)} />
            <Choice label="Đầu đường kích thước" value={head} options={[["tick", "Gạch chéo"], ["arrow", "Mũi tên"]]} onChange={(v) => set("head", v)} />
          </More>
        </>
      }
      onBack={onBack}
      onClose={onClose}
    >
      {active && <SheetCanvas sheet={active} head={head} />}
    </StudioShell>
  );
}
