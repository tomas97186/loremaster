/** Rimontato a ogni cambio di sezione della campagna: anima l'ingresso della pagina. */
export default function CampaignTemplate({ children }: { children: React.ReactNode }) {
  return <div className="animate-fade-up">{children}</div>;
}
