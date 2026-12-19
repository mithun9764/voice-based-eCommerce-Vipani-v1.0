import { Link, useSearchParams } from "react-router-dom";
import { Camera, Users } from "lucide-react";
import { useApi } from "../../hooks/useAsync";
import { useAuth } from "../../hooks/useAuth";
import type { FeedItem } from "../../types";
import { FeedList } from "../../components/commerce";
import { EmptyState, ErrorState, SkeletonGrid, Tabs } from "../../components/ui";

type Filter = "all" | "posts" | "videos" | "ads";

export default function Community() {
  const [params, setParams] = useSearchParams();
  const filter = (["all", "posts", "videos", "ads"].includes(params.get("filter") ?? "") ? params.get("filter") : "all") as Filter;
  const { user } = useAuth();
  const { data, error, reload } = useApi<FeedItem[]>(`/feed?filter=${filter}`);

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold md:text-3xl">Sector 2 community</h1>
          <p className="text-sm muted">Real experiences from neighbours, plus trends built from opted-in purchases.</p>
        </div>
        {user?.role === "customer" && <Link to="/post/new" className="btn btn-primary"><Camera className="h-4 w-4" /> Share</Link>}
      </div>
      <Tabs<Filter> value={filter} onChange={(f) => setParams(f === "all" ? {} : { filter: f }, { replace: true })}
        tabs={[{ id: "all", label: "Everything" }, { id: "posts", label: "Posts" }, { id: "videos", label: "Videos" }, { id: "ads", label: "Trending buys" }]} />
      {error ? <ErrorState error={error} onRetry={reload} /> : !data ? <SkeletonGrid n={2} className="grid gap-4" /> : data.length === 0 ? (
        <EmptyState icon={<Users className="h-6 w-6" />} title={filter === "ads" ? "No trending buys yet" : "Nothing here yet"}
          body={filter === "ads" ? "A trending card appears once 3 or more neighbours opt in to count their purchase of the same product." : "Be the first to share a purchase with your neighbours."} />
      ) : <FeedList items={data} />}
    </div>
  );
}
