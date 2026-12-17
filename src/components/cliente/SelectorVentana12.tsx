import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useModoVentana12, type ModoVentana12 } from '@/lib/ventana12';

/** Botón para elegir si los 12 meses incluyen el mes en curso o son los 12 ya cerrados. */
export function SelectorVentana12() {
  const [modo, setModo] = useModoVentana12();
  return (
    <Tabs value={modo} onValueChange={v => setModo(v as ModoVentana12)}>
      <TabsList className="w-full sm:w-auto">
        <TabsTrigger value="enCurso" className="flex-1 sm:flex-none">Con el mes en curso</TabsTrigger>
        <TabsTrigger value="cerrados" className="flex-1 sm:flex-none">Meses cerrados</TabsTrigger>
      </TabsList>
    </Tabs>
  );
}
