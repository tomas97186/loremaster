/** Rimontato a ogni cambio di sezione: anima l'ingresso della pagina. */
export default function AppTemplate({ children }: { children: React.ReactNode }) {
  return <div className="animate-fade-up">{children}</div>;
}
