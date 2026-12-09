import React, { useEffect } from 'react'
import { observer } from 'mobx-react-lite'
import { restoreDialogFocusTarget } from 'libs/dialogFocus'
import { useStore } from './hooks/useStore'
import GroupEditorPopover from './TabGroup/GroupEditorPopover'

// Palette editing also works when a group's virtualized header is unmounted.
export default observer(function PaletteGroupEditor() {
  const { actionStore, tabGroupStore, focusStore } = useStore()
  const { groupEditorId, groupEditorSearchAnchor } = actionStore
  const group =
    groupEditorId == null ? null : tabGroupStore?.getTabGroup(groupEditorId)

  useEffect(() => {
    if (groupEditorId == null || group) return
    actionStore.closeGroupEditor()
    restoreDialogFocusTarget(groupEditorSearchAnchor)
  }, [actionStore, groupEditorId, groupEditorSearchAnchor, group])

  if (!group) return null
  return (
    <GroupEditorPopover
      key={group.id}
      groupId={group.id}
      commitDraftRef={actionStore.groupEditorCommitRef}
      anchorEl={
        groupEditorSearchAnchor ||
        focusStore.focusedItem?.nodeRef?.current ||
        actionStore.paletteFocusTarget
      }
      initialTitle={group.title || ''}
      initialColor={group.color}
      open
      onClose={actionStore.closeGroupEditor}
      onRename={(title) => tabGroupStore.renameGroup(group.id, title)}
      onRecolor={(color) => tabGroupStore.recolorGroup(group.id, color)}
    />
  )
})
