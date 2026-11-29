// A list of the branches on this page, grouped by kind, so you can jump to one
// while the cards themselves stay hidden until their passage is on screen.
import { useState } from "react";
import { Library } from "lucide-react";
import type { TreeNode } from "../../data/types";
import { collectionGroups } from "../../lib/collection";

interface Props {
  nodes: TreeNode[];
  onOpen: (node: TreeNode) => void;
}

export function BranchCollection({ nodes, onOpen }: Props) {
  const [open, setOpen] = useState(false);
  const groups = collectionGroups(nodes);
  if (!groups.length) return null;
  return (
    <div className="collection-wrap">
      <button className={`card-tool${open ? " on" : ""}`} aria-expanded={open} aria-haspopup="menu" data-testid="branch-collection"
        aria-label={`Collection, ${nodes.length}`} title="Jump to a link, definition, or note"
        onClick={() => setOpen((v) => !v)}>
        <Library size={15} aria-hidden />
      </button>
      {open && (
        <div className="collection" role="menu" aria-label="Collection">
          {groups.map((g) => (
            <div key={g.id} role="group" aria-label={g.label}>
              <p className="collection-label mono-label">{g.label}</p>
              {g.items.map((n) => (
                <button key={n.id} role="menuitem" className="collection-item" onClick={() => { setOpen(false); onOpen(n); }}>
                  <span className="serif">{n.title}</span>
                  {n.anchors[0] && <span className="collection-quote">“{n.anchors[0].quote.slice(0, 80)}{n.anchors[0].quote.length > 80 ? "…" : ""}”</span>}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
