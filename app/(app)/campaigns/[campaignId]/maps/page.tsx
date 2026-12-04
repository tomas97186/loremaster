import { createClient } from "@/lib/db/client";
import type { GameMap, Location } from "@/lib/db/types";
import { EntityListPage } from "@/components/entity-list";

type MapRow = Pick<GameMap, "id" | "name" | "image_url" | "location_id" | "width" | "height" | "grid_size">;

export default async function MapsPage({
  params,
}: {
  params: Promise<{ campaignId: string }>;
}) {
  const { campaignId } = await params;
  const supabase = await createClient();
  const [{ data: maps }, { data: locations }] = await Promise.all([
    supabase
      .from("maps")
      .select("id, name, image_url, location_id, width, height, grid_size")
      .eq("campaign_id", campaignId)
      .order("name")
      .returns<MapRow[]>(),
    supabase
      .from("locations")
      .select("id, name")
      .eq("campaign_id", campaignId)
      .returns<Pick<Location, "id" | "name">[]>(),
  ]);
  const locationName = new Map((locations ?? []).map((l) => [l.id, l.name]));

  return (
    <EntityListPage
      title="Mappe"
      newHref={`/campaigns/${campaignId}/maps/new`}
      newLabel="Nuova mappa"
      items={maps ?? []}
      basePath={(m) => `/campaigns/${campaignId}/maps/${m.id}`}
      emptyTitle="Nessuna mappa ancora"
      emptyDescription="Carica un'immagine, calibra la griglia e importa i muri da un JSON."
      renderCard={(map) => (
        <>
          {map.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={map.image_url}
              alt=""
              className="-mx-5 -mt-5 mb-4 h-36 w-[calc(100%+2.5rem)] max-w-none object-cover"
            />
          ) : null}
          <h2 className="font-display text-lg font-semibold text-text">{map.name}</h2>
          <p className="mt-1 text-sm text-text-muted">
            {Math.round(map.width / map.grid_size)}×{Math.round(map.height / map.grid_size)} celle
            {map.location_id && locationName.get(map.location_id)
              ? ` · ${locationName.get(map.location_id)}`
              : ""}
          </p>
        </>
      )}
    />
  );
}
