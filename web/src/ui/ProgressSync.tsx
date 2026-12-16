import { useEffect, useState } from "react";
import {
  enroll,
  getDevices,
  getPairCode,
  getSafetyCopy,
  leave,
  resetRecovery,
  revokeDevice,
  syncNow,
  useSyncStatus,
} from "../store/syncClient";
import "./progress-sync.css";

type Device = Awaited<ReturnType<typeof getDevices>>[number];
const labelDefault = () =>
  /iPad|Tablet/i.test(navigator.userAgent)
    ? "iPad / 平板"
    : /iPhone|Mobile/i.test(navigator.userAgent)
      ? "手机浏览器"
      : "电脑浏览器";
const fromHash = () => {
  if (!location.hash.startsWith("#/me?")) return "";
  return (
    new URLSearchParams(location.hash.split("?")[1] || "").get("pair") ?? ""
  );
};
const formatCode = (s: string) => s.match(/.{1,4}/g)?.join("-") ?? s;

export function ProgressSync() {
  const status = useSyncStatus();
  const [code, setCode] = useState(fromHash);
  const [showJoin, setShowJoin] = useState(() => !!fromHash());
  const [label, setLabel] = useState(labelDefault);
  const [pair, setPair] = useState("");
  const [copied, setCopied] = useState(false);
  const [recovery, setRecovery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [devices, setDevices] = useState<Device[]>([]);
  const [hasBackup, setHasBackup] = useState(() => {
    try {
      return !!getSafetyCopy();
    } catch {
      return false;
    }
  });
  const [showManage, setShowManage] = useState(false);

  useEffect(() => {
    // Pairing codes stay in the URL fragment, not request or referrer logs.
    if (fromHash())
      history.replaceState(
        history.state,
        "",
        location.pathname + location.search + "#/me",
      );
  }, []);
  const run = async (fn: () => Promise<void>) => {
    if (loading) return;
    setLoading(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作未完成，请重试。");
    } finally {
      setLoading(false);
    }
  };
  const connect = (action: "create" | "join") =>
    run(async () => {
      if (
        !window.confirm(
          action === "create"
            ? "将这台设备的词汇复习进度上传到云端？不会上传打字统计、主题或当前题组。"
            : "连接时会先保留本机备份。不重叠的词会保留；同一个词的旧快照优先采用最近复习的记录。继续？",
        )
      )
        return;
      const r = await enroll(action, label, code);
      setCode("");
      setShowJoin(false);
      setRecovery(r ?? "");
      setHasBackup(true);
    });
  const pairDevice = () =>
    run(async () => {
      setPair(await getPairCode());
      setCopied(false);
    });
  const disconnect = (all: boolean) =>
    run(async () => {
      if (
        !window.confirm(
          all
            ? "确定删除云端进度并断开所有设备？本机进度保留，此操作不可撤销。"
            : "解除当前浏览器配对？本机进度保留，不影响其他设备。",
        )
      )
        return;
      await leave(all);
      setPair("");
      setCopied(false);
      setRecovery("");
      setShowManage(false);
      setDevices([]);
    });
  const downloadBackup = () => {
    const data = getSafetyCopy();
    if (!data) return;
    const url = URL.createObjectURL(
      new Blob([data], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "word-atlas-before-sync.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className="progress-sync">
      <h4>进度同步</h4>
      <p className="muted">
        {status.connected
          ? "已连接。打开词光或恢复联网时自动同步。"
          : "默认关闭。不注册，只在你配对的设备之间同步词汇学习进度。"}
      </p>
      {status.connected && (
        <p role="status" className="muted">
          {status.busy
            ? "正在同步…"
            : status.last
              ? `上次同步：${new Date(status.last).toLocaleString()}`
              : "尚未完成首次同步"}
        </p>
      )}
      {(error || status.error) && (
        <p role="alert" className="warn-text">
          {error || status.error}
        </p>
      )}
      {!status.connected ? (
        <>
          <div className="sync-field">
            <label htmlFor="sync-device">设备名称</label>
            <input
              id="sync-device"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              maxLength={42}
            />
          </div>
          <div className="data-actions">
            <button
              type="button"
              disabled={loading}
              className="btn btn-primary"
              onClick={() => void connect("create")}
            >
              开启同步
            </button>
            <button
              type="button"
              disabled={loading}
              className="btn btn-ghost"
              onClick={() => setShowJoin(!showJoin)}
            >
              连接已有进度
            </button>
          </div>
          {showJoin && (
            <form
              className="sync-field"
              onSubmit={(e) => {
                e.preventDefault();
                void connect("join");
              }}
            >
              <label htmlFor="sync-code">配对码或恢复码</label>
              <input
                id="sync-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                maxLength={65}
                placeholder="在已连接设备上生成"
              />
              <button
                className="btn btn-primary"
                disabled={loading || !code.trim()}
              >
                连接
              </button>
            </form>
          )}
        </>
      ) : (
        <>
          <div className="data-actions">
            <button
              className="btn btn-primary"
              disabled={loading}
              onClick={() => void pairDevice()}
            >
              配对另一台设备
            </button>
            <button
              className="btn btn-ghost"
              disabled={status.busy}
              onClick={() => void syncNow()}
            >
              立即同步
            </button>
            <button
              className="btn btn-ghost"
              disabled={loading}
              onClick={() =>
                void run(async () => {
                  if (!showManage) setDevices(await getDevices());
                  setShowManage(!showManage);
                })
              }
            >
              管理设备
            </button>
          </div>
          {pair && (
            <div className="sync-secret">
              <p>在另一台设备的「我的 → 进度同步 → 连接已有进度」粘贴配对码。5 分钟内有效，只能使用一次。</p>
              <code>{formatCode(pair)}</code>
              {typeof navigator.clipboard?.writeText === "function" && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => void run(async () => {
                    try {
                      await navigator.clipboard.writeText(formatCode(pair));
                      setCopied(true);
                    } catch {
                      throw new Error("无法访问剪贴板，请选中上方的配对码手动复制。");
                    }
                  })}
                >
                  复制配对码
                </button>
              )}
              {copied && <span className="muted" role="status"> 已复制</span>}
            </div>
          )}
          {showManage && (
            <div className="sync-manage">
              <ul>
                {devices.map((d) => (
                  <li key={d.id}>
                    {d.label}
                    {d.id === status.deviceId ? (
                      "（本机）"
                    ) : (
                      <button
                        className="btn btn-ghost"
                        disabled={loading}
                        onClick={() =>
                          void run(async () => {
                            await revokeDevice(d.id);
                            setDevices(await getDevices());
                          })
                        }
                      >
                        解除配对
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <div className="data-actions">
                <button
                  className="btn btn-ghost"
                  disabled={loading}
                  onClick={() =>
                    void run(async () => {
                      if (confirm("生成新恢复码？旧恢复码将立即失效。"))
                        setRecovery(await resetRecovery());
                    })
                  }
                >
                  更新恢复码
                </button>
                <button
                  className="btn btn-ghost"
                  disabled={loading || status.busy}
                  onClick={() => void disconnect(false)}
                >
                  解除本机配对
                </button>
                <button
                  className="btn btn-ghost btn-danger"
                  disabled={loading || status.busy}
                  onClick={() => void disconnect(true)}
                >
                  删除云端进度
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {recovery && (
        <div className="sync-secret">
          <p>
            请保存恢复码。没有已配对设备时，凭此码可找回进度。不要与他人分享。
          </p>
          <code>{formatCode(recovery)}</code>
          <button className="btn btn-ghost" onClick={() => setRecovery("")}>
            我已保存
          </button>
        </div>
      )}
      {hasBackup && (
        <button className="btn btn-ghost" onClick={downloadBackup}>
          下载配对前的本机备份
        </button>
      )}
    </div>
  );
}
