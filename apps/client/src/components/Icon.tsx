import type { Icon as Glyph } from '@phosphor-icons/react';
import { ArrowsOutSimple } from '@phosphor-icons/react/dist/csr/ArrowsOutSimple';
import { ArrowUUpLeft } from '@phosphor-icons/react/dist/csr/ArrowUUpLeft';
import { ArrowUUpRight } from '@phosphor-icons/react/dist/csr/ArrowUUpRight';
import { Asterisk } from '@phosphor-icons/react/dist/csr/Asterisk';
import { BookBookmark } from '@phosphor-icons/react/dist/csr/BookBookmark';
import { Books } from '@phosphor-icons/react/dist/csr/Books';
import { CalendarBlank } from '@phosphor-icons/react/dist/csr/CalendarBlank';
import { CaretDown } from '@phosphor-icons/react/dist/csr/CaretDown';
import { CaretLeft } from '@phosphor-icons/react/dist/csr/CaretLeft';
import { CaretRight } from '@phosphor-icons/react/dist/csr/CaretRight';
import { ChartLine } from '@phosphor-icons/react/dist/csr/ChartLine';
import { Check } from '@phosphor-icons/react/dist/csr/Check';
import { CheckCircle } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { CirclesThree } from '@phosphor-icons/react/dist/csr/CirclesThree';
import { ClockCounterClockwise } from '@phosphor-icons/react/dist/csr/ClockCounterClockwise';
import { Code } from '@phosphor-icons/react/dist/csr/Code';
import { Columns } from '@phosphor-icons/react/dist/csr/Columns';
import { Copy } from '@phosphor-icons/react/dist/csr/Copy';
import { CornersOut } from '@phosphor-icons/react/dist/csr/CornersOut';
import { DotsThree } from '@phosphor-icons/react/dist/csr/DotsThree';
import { Eye } from '@phosphor-icons/react/dist/csr/Eye';
import { EyeSlash } from '@phosphor-icons/react/dist/csr/EyeSlash';
import { FileText } from '@phosphor-icons/react/dist/csr/FileText';
import { Folder } from '@phosphor-icons/react/dist/csr/Folder';
import { FolderPlus } from '@phosphor-icons/react/dist/csr/FolderPlus';
import { Gear } from '@phosphor-icons/react/dist/csr/Gear';
import { Graph } from '@phosphor-icons/react/dist/csr/Graph';
import { Hash } from '@phosphor-icons/react/dist/csr/Hash';
import { House } from '@phosphor-icons/react/dist/csr/House';
import { Image } from '@phosphor-icons/react/dist/csr/Image';
import { Link } from '@phosphor-icons/react/dist/csr/Link';
import { ListBullets } from '@phosphor-icons/react/dist/csr/ListBullets';
import { ListChecks } from '@phosphor-icons/react/dist/csr/ListChecks';
import { ListNumbers } from '@phosphor-icons/react/dist/csr/ListNumbers';
import { LockSimple } from '@phosphor-icons/react/dist/csr/LockSimple';
import { MagnifyingGlass } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { Minus } from '@phosphor-icons/react/dist/csr/Minus';
import { NotePencil } from '@phosphor-icons/react/dist/csr/NotePencil';
import { Notebook } from '@phosphor-icons/react/dist/csr/Notebook';
import { Planet } from '@phosphor-icons/react/dist/csr/Planet';
import { Plus } from '@phosphor-icons/react/dist/csr/Plus';
import { Quotes } from '@phosphor-icons/react/dist/csr/Quotes';
import { SidebarSimple } from '@phosphor-icons/react/dist/csr/SidebarSimple';
import { Square } from '@phosphor-icons/react/dist/csr/Square';
import { Star } from '@phosphor-icons/react/dist/csr/Star';
import { SunHorizon } from '@phosphor-icons/react/dist/csr/SunHorizon';
import { Table } from '@phosphor-icons/react/dist/csr/Table';
import { Target } from '@phosphor-icons/react/dist/csr/Target';
import { TrashSimple } from '@phosphor-icons/react/dist/csr/TrashSimple';
import { Tray } from '@phosphor-icons/react/dist/csr/Tray';
import { TrayArrowDown } from '@phosphor-icons/react/dist/csr/TrayArrowDown';
import { TreeStructure } from '@phosphor-icons/react/dist/csr/TreeStructure';
import { X } from '@phosphor-icons/react/dist/csr/X';

const GLYPHS = {
  search: MagnifyingGlass,
  plus: Plus,
  minus: Minus,
  close: X,
  minimise: Minus,
  maximise: Square,
  restore: Copy,
  star: Star,
  trash: TrashSimple,
  lock: LockSimple,
  eye: Eye,
  eyeOff: EyeSlash,
  details: SidebarSimple,
  beside: Columns,
  history: ClockCounterClockwise,
  focus: ArrowsOutSimple,
  fit: CornersOut,
  more: DotsThree,
  left: CaretLeft,
  right: CaretRight,
  down: CaretDown,
  check: Check,
  undo: ArrowUUpLeft,
  redo: ArrowUUpRight,
  bullets: ListBullets,
  numbers: ListNumbers,
  tasks: ListChecks,
  quote: Quotes,
  code: Code,
  table: Table,
  image: Image,
  link: Link,
  cite: BookBookmark,
  footnote: Asterisk,
  file: FileText,
  capture: TrayArrowDown,
  calendar: CalendarBlank,
  home: House,
  inbox: Tray,
  notes: Notebook,
  books: Books,
  write: NotePencil,
  daily: SunHorizon,
  done: CheckCircle,
  graph: Graph,
  folder: Folder,
  folderPlus: FolderPlus,
  tag: Hash,
  settings: Gear,
  galaxy: Planet,
  network: Graph,
  clusters: CirclesThree,
  radial: Target,
  mindmap: TreeStructure,
  timeline: ChartLine,
} satisfies Record<string, Glyph>;

export type IconName = keyof typeof GLYPHS;

export function Icon({ name, size = 18, filled }: { name: IconName; size?: number; filled?: boolean }) {
  const Glyph = GLYPHS[name];
  return <Glyph className="icon" size={size} weight={filled ? 'fill' : 'regular'} aria-hidden="true" />;
}
