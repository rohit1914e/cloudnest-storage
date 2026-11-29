import type { Metadata } from "next";
import { FolderView } from "@/components/app/folder-view";

export const metadata: Metadata = { title: "Folder" };

export default async function FolderPage({ params }: PageProps<"/files/[id]">) {
  const { id } = await params;
  return <FolderView folderId={id} />;
}
