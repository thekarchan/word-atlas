import { ArrowRight } from "lucide-react";
import { greeting } from "../lib/greeting";
import { dayKey, useStore } from "../store/store";
import { JourneyArt } from "../ui/JourneyArt";

export function EarlyToday({ start, pending, error }: { start: () => void; pending: boolean; error: string | null }) {
  const progress = useStore((s) => s.progress);
  const now = new Date();
  const session = progress.session;
  const active = session && !session.finished;
  const reviewed = progress.days[dayKey(now)]?.r ?? 0;
  return (
    <div className="page today today-startup">
      <header className="greet">
        <p className="eyebrow">{now.getMonth() + 1}月{now.getDate()}日 · 星期{"日一二三四五六"[now.getDay()]}</p>
        <h1 className="display">{greeting(now.getHours())}，探索者。</h1>
      </header>
      <section className="journey">
        <JourneyArt className="journey-art" />
        <div className="journey-body">
          <p className="eyebrow eyebrow-light">{active ? "旅程进行中" : "今日旅程"}</p>
          <h2>{active ? <>还剩 <b>{session.steps.length - session.index}</b> 步</> : <>今日答题 <b>{reviewed}</b></>}</h2>
          <p className="journey-lede">以上是本机的学习记录。</p>
          {error && <p role="alert">{error}</p>}
          <div className="journey-actions">
            <button className="btn btn-primary btn-xl" onClick={start} disabled={pending && !error}>
              {error ? "重新加载" : pending ? "正在准备学习…" : active ? "继续旅程" : "开始今天的旅程"} <ArrowRight size={20} />
            </button>
            <a className="btn btn-glass" href={`${import.meta.env.BASE_URL}dictionary/`}>打开词典</a>
          </div>
        </div>
      </section>
    </div>
  );
}
