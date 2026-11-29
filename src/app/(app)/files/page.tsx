import type { Metadata } from "next";
import { FolderView } from "@/components/app/folder-view";

export const metadata: Metadata = { title: "My files" };

export default function FilesPage() {
  return <FolderView folderId={null} />;
}
