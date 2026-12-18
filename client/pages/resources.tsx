import { WorkspaceShell } from "../../components/navigation/workspace-shell";
import { useBlocker, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { ResourcePanel } from "../../components/resources/resource-panel";
export default function ResourcesPage() {
  const { workspaceId = "default" } = useParams({ strict: false });
  const [resourceProtected, setResourceProtected] = useState(false);
  useBlocker({ shouldBlockFn: () => resourceProtected && !window.confirm("未登録または登録結果を確認中の資料があります。このまま移動しますか？"), enableBeforeUnload: resourceProtected });
  return <WorkspaceShell workspaceId={workspaceId} breadcrumbs={[{ label: "参考資料" }]}>
    <main className="workspace page-container">
      <div className="collection-header">
        <div className="collection-title-group">
          <h1>参考資料</h1>
          <p className="collection-subtitle">一次資料・公式ドキュメント・記事を管理し、ノートや学習項目の根拠として紐づけます。</p>
        </div>
      </div>
      <ResourcePanel workspaceId={workspaceId} showHeading={false} onDraftProtectionChange={setResourceProtected} />
    </main>
  </WorkspaceShell>;
}
