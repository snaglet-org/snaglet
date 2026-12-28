import { forwardRef, type DragEvent as ReactDragEvent } from 'react';
import { PANE_ITEM_MIME } from '@desktop/utils/paneDrag';
import type { DetailSelection } from '@desktop/pages/Dashboard/selection/types';
import {
  BaseTreeRow,
  Tree,
  TreeChildren,
  TreeGroup,
  type BaseTreeRowProps,
} from './SidebarTreeBase';

export { Tree, TreeChildren, TreeGroup };

export interface TreeRowProps extends BaseTreeRowProps {
  /** Desktop-only payload for dragging a tree row into a workspace pane. */
  paneSelection?: DetailSelection;
}

export const TreeRow = forwardRef<HTMLElement, TreeRowProps>(function TreeRow(
  { paneSelection, draggable, onDragStart, ...props },
  ref
) {
  const handleDragStart = (event: ReactDragEvent<HTMLElement>) => {
    if (paneSelection && !event.dataTransfer.getData(PANE_ITEM_MIME)) {
      event.dataTransfer.setData(PANE_ITEM_MIME, JSON.stringify(paneSelection));
      event.dataTransfer.effectAllowed = 'all';
    }
    onDragStart?.(event);
  };

  return (
    <BaseTreeRow
      {...props}
      ref={ref}
      draggable={draggable ?? Boolean(paneSelection)}
      onDragStart={handleDragStart}
    />
  );
});
