import { IoAttachOutline, IoImageOutline } from 'react-icons/io5';

export default function UnsupportedAttachments() {
  return <>
    <button className="create-post-tool" type="button" aria-label="Add images (not supported)" title="Image uploads are not supported by the API." disabled><IoImageOutline className="icon" size={24} aria-hidden="true" /></button>
    <button className="create-post-tool" type="button" aria-label="Attach files (not supported)" title="File uploads are not supported by the API." disabled><IoAttachOutline className="icon" size={24} aria-hidden="true" /></button>
  </>;
}
