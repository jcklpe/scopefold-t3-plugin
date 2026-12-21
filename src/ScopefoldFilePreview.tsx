import { Suspense } from "react";

import { useRenderedAppearance } from "../../hooks/useTheme";
import { useDiffThemeName } from "../../lib/diffRendering";
import { ScopefoldCodeBlock, canUseScopefold } from "./ScopefoldCodeBlock";

export function scopefoldPreviewLanguage(path: string | null, code: string | undefined) {
  const extension = path?.match(/\.([^.\/\\]+)$/)?.[1]?.toLowerCase();
  return extension && code !== undefined && canUseScopefold(extension, code) ? extension : null;
}

export function ScopefoldFilePreview({ code, language, wordWrap }: {
  code: string;
  language: string;
  wordWrap: boolean;
}) {
  const appearance = useRenderedAppearance();
  const themeName = useDiffThemeName(appearance);
  const plain = <pre className="bracket-file-plain"><code>{code}</code></pre>;
  return (
    <div className="bracket-file-preview flex min-h-0 flex-1 overflow-auto" data-wrap={wordWrap}>
      <Suspense fallback={plain}>
        <ScopefoldCodeBlock code={code} language={language} themeName={themeName} isStreaming={false} lineNumbers>
          {plain}
        </ScopefoldCodeBlock>
      </Suspense>
    </div>
  );
}
