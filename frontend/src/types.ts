export interface BlockUIContextType {
  isModalOpen: boolean;
  mode: "create" | "edit";
  editingBlockId: string | null;
  // the project a new block starts in: the one the page is showing, if any
  newBlockProject: string;
  openCreateModal: (project?: string) => void;
  openEditModal: (blockId: string) => void;
  closeModal: () => void;
}
