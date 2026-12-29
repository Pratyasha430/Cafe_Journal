import {useState} from 'react';
import {
  Camera,
  Loader2,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  addCafeMenuItem,
  deleteCafeMenuItem,
  deleteCafePhoto,
  updateCafeMenuItem,
  updateCafePhoto,
  uploadCafePhoto,
} from '../lib/cafeMedia';
import type {
  CafeOwnerData,
  OwnerMenuItemDoc,
  OwnerPhotoCategory,
  OwnerPhotoDoc,
} from '../lib/types';
import {useAppAuth} from './AuthProvider';

const CATEGORY_OPTIONS: {value: OwnerPhotoCategory; label: string}[] = [
  {value: 'cover', label: 'Cover photo'},
  {value: 'interior', label: 'Interior'},
  {value: 'exterior', label: 'Exterior'},
  {value: 'food', label: 'Food & drinks'},
  {value: 'menu', label: 'Menu board'},
];

interface OwnerMediaManagerProps {
  placeId: string;
  displayName: string;
  ownerData: CafeOwnerData;
  onOwnerDataUpdated: (placeId: string, next: CafeOwnerData) => void;
}

export function OwnerMediaManager({
  placeId,
  displayName,
  ownerData,
  onOwnerDataUpdated,
}: OwnerMediaManagerProps) {
  const {user, authReady, authError, signInWithGoogle, signOut} = useAppAuth();

  // Photo upload form
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoCategory, setPhotoCategory] = useState<OwnerPhotoCategory>('food');
  const [photoCaption, setPhotoCaption] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  // Photo edit state
  const [editingPhotoId, setEditingPhotoId] = useState<string | null>(null);
  const [editPhotoCategory, setEditPhotoCategory] = useState<OwnerPhotoCategory>('food');
  const [editPhotoCaption, setEditPhotoCaption] = useState('');
  const [editPhotoAsCover, setEditPhotoAsCover] = useState(false);
  const [busyPhotoId, setBusyPhotoId] = useState<string | null>(null);

  // Menu item create/edit form
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemCategory, setItemCategory] = useState('Coffee & Drinks');
  const [itemName, setItemName] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemDescription, setItemDescription] = useState('');
  const [itemFile, setItemFile] = useState<File | null>(null);
  const [removeItemPhoto, setRemoveItemPhoto] = useState(false);
  const [savingItem, setSavingItem] = useState(false);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const profileOwnerId = ownerData.profile?.ownerId ?? null;
  const isOwner = Boolean(user && (!profileOwnerId || profileOwnerId === user.uid));
  const managedByOther = Boolean(user && profileOwnerId && profileOwnerId !== user.uid);

  const resetMenuForm = () => {
    setEditingItemId(null);
    setItemCategory('Coffee & Drinks');
    setItemName('');
    setItemPrice('');
    setItemDescription('');
    setItemFile(null);
    setRemoveItemPhoto(false);
  };

  const handleUploadPhoto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !photoFile) {
      setErrorMessage('Choose an image file first.');
      return;
    }
    setErrorMessage('');
    setStatusMessage('');
    setUploadingPhoto(true);
    try {
      const res = await uploadCafePhoto({
        placeId,
        displayName,
        user,
        file: photoFile,
        category: photoCategory,
        caption: photoCaption,
      });
      const nextProfile = ownerData.profile
        ? {
            ...ownerData.profile,
            coverPhotoUrl: res.updatedCoverUrl ?? ownerData.profile.coverPhotoUrl,
            coverPhotoId: res.updatedCoverId ?? ownerData.profile.coverPhotoId,
          }
        : {
            placeId,
            ownerId: user.uid,
            displayName,
            coverPhotoUrl: res.updatedCoverUrl ?? '',
            coverPhotoId: res.updatedCoverId ?? '',
            createdAt: null,
            updatedAt: null,
          };

      onOwnerDataUpdated(placeId, {
        ...ownerData,
        status: 'loaded',
        profile: nextProfile,
        photos: [res.photo, ...ownerData.photos],
      });
      setPhotoFile(null);
      setPhotoCaption('');
      setStatusMessage('Photo uploaded.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to upload photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const startEditPhoto = (photo: OwnerPhotoDoc) => {
    setEditingPhotoId(photo.photoId);
    setEditPhotoCategory(photo.category);
    setEditPhotoCaption(photo.caption);
    setEditPhotoAsCover(ownerData.profile?.coverPhotoId === photo.photoId);
    setErrorMessage('');
    setStatusMessage('');
  };

  const handleSavePhotoEdit = async (photo: OwnerPhotoDoc) => {
    if (!user) return;
    setBusyPhotoId(photo.photoId);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const res = await updateCafePhoto({
        placeId,
        photo,
        user,
        category: editPhotoCategory,
        caption: editPhotoCaption,
        setAsCover: editPhotoAsCover,
        displayName,
      });
      const nextPhotos = ownerData.photos.map((p) =>
        p.photoId === photo.photoId
          ? {...p, category: editPhotoCategory, caption: editPhotoCaption.trim().slice(0, 240)}
          : p,
      );
      const nextProfile = ownerData.profile
        ? {
            ...ownerData.profile,
            coverPhotoUrl: res.updatedCoverUrl ?? ownerData.profile.coverPhotoUrl,
            coverPhotoId: res.updatedCoverId ?? ownerData.profile.coverPhotoId,
          }
        : null;
      onOwnerDataUpdated(placeId, {
        ...ownerData,
        profile: nextProfile,
        photos: nextPhotos,
      });
      setEditingPhotoId(null);
      setStatusMessage('Photo updated.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to update photo.');
    } finally {
      setBusyPhotoId(null);
    }
  };

  const handleDeletePhoto = async (photo: OwnerPhotoDoc) => {
    if (!user) return;
    setBusyPhotoId(photo.photoId);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const remaining = ownerData.photos.filter((p) => p.photoId !== photo.photoId);
      const res = await deleteCafePhoto({
        placeId,
        photo,
        user,
        currentProfile: ownerData.profile,
        remainingPhotos: remaining,
      });
      const nextProfile = ownerData.profile
        ? {
            ...ownerData.profile,
            coverPhotoUrl: res.updatedCoverUrl ?? ownerData.profile.coverPhotoUrl,
            coverPhotoId: res.updatedCoverId ?? ownerData.profile.coverPhotoId,
          }
        : null;
      onOwnerDataUpdated(placeId, {
        ...ownerData,
        profile: nextProfile,
        photos: remaining,
      });
      setStatusMessage('Photo deleted.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to delete photo.');
    } finally {
      setBusyPhotoId(null);
    }
  };

  const startEditItem = (item: OwnerMenuItemDoc) => {
    setEditingItemId(item.itemId);
    setItemCategory(item.category);
    setItemName(item.name);
    setItemPrice(item.price);
    setItemDescription(item.description);
    setItemFile(null);
    setRemoveItemPhoto(false);
    setErrorMessage('');
    setStatusMessage('');
  };

  const handleSaveMenuItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingItem(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      if (editingItemId) {
        const current = ownerData.menuItems.find((m) => m.itemId === editingItemId);
        if (!current) throw new Error('Menu item no longer exists.');
        const updated = await updateCafeMenuItem({
          placeId,
          item: current,
          user,
          category: itemCategory,
          name: itemName,
          price: itemPrice,
          description: itemDescription,
          file: itemFile,
          removePhoto: removeItemPhoto,
        });
        onOwnerDataUpdated(placeId, {
          ...ownerData,
          menuItems: ownerData.menuItems.map((m) => (m.itemId === updated.itemId ? updated : m)),
        });
        setStatusMessage('Menu item updated.');
      } else {
        const created = await addCafeMenuItem({
          placeId,
          displayName,
          user,
          category: itemCategory,
          name: itemName,
          price: itemPrice,
          description: itemDescription,
          file: itemFile,
        });
        const nextProfile = ownerData.profile ?? {
          placeId,
          ownerId: user.uid,
          displayName,
          coverPhotoUrl: '',
          coverPhotoId: '',
          createdAt: null,
          updatedAt: null,
        };
        onOwnerDataUpdated(placeId, {
          ...ownerData,
          status: 'loaded',
          profile: nextProfile,
          menuItems: [created, ...ownerData.menuItems],
        });
        setStatusMessage('Menu item added.');
      }
      resetMenuForm();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save menu item.');
    } finally {
      setSavingItem(false);
    }
  };

  const handleDeleteMenuItem = async (item: OwnerMenuItemDoc) => {
    if (!user) return;
    setBusyItemId(item.itemId);
    setErrorMessage('');
    setStatusMessage('');
    try {
      await deleteCafeMenuItem({placeId, item, user});
      onOwnerDataUpdated(placeId, {
        ...ownerData,
        menuItems: ownerData.menuItems.filter((m) => m.itemId !== item.itemId),
      });
      if (editingItemId === item.itemId) resetMenuForm();
      setStatusMessage('Menu item deleted.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to delete menu item.');
    } finally {
      setBusyItemId(null);
    }
  };

  if (!authReady) {
    return (
      <div className="rounded-[8px] border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] p-4 text-xs text-[#6E5B4F] dark:text-[#C8B6A4] flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
        Checking account status...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="rounded-[8px] border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] p-4 space-y-3">
        <div>
          <p className="text-sm font-medium text-[#332118] dark:text-[#F2E9DB]">Manage photos and menu</p>
          <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-1">
            Are you the owner of {displayName}? Sign in with a verified Google account to upload cover, interior, exterior, food, and menu board photos or add menu items with prices.
          </p>
        </div>
        {authError && <p className="text-xs text-[#A85538] dark:text-[#E08E6D]">{authError}</p>}
        <button
          type="button"
          onClick={() => void signInWithGoogle()}
          className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-[8px] bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] text-xs font-medium hover:bg-[#241610] dark:hover:bg-[#B25C3E] transition-colors cursor-pointer"
        >
          <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
          Sign in with Google
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-[8px] border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="min-w-0">
          <p className="font-medium text-[#332118] dark:text-[#F2E9DB] truncate">
            Signed in as {user.displayName || user.email}
          </p>
          {!user.emailVerified && (
            <p className="text-[#A85538] dark:text-[#E08E6D] mt-0.5">
              Verify your Google account email before uploading.
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FFFCF8] dark:bg-[#2B1E17] text-[#332118] dark:text-[#F2E9DB] hover:border-[#332118] dark:hover:border-[#C86D4D] cursor-pointer shrink-0"
        >
          <LogOut className="w-3 h-3" aria-hidden="true" />
          Sign out
        </button>
      </div>

      {managedByOther && (
        <div className="rounded-[8px] border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] p-4 text-xs text-[#6E5B4F] dark:text-[#C8B6A4]">
          This cafe&apos;s owner photos and menu are already managed by another verified owner account.
        </div>
      )}

      {errorMessage && (
        <p role="alert" className="text-xs text-[#A85538] dark:text-[#E08E6D] bg-[#FAF5ED] dark:bg-[#221812] border border-[#A85538]/50 dark:border-[#C86D4D]/50 rounded-[8px] p-3">
          {errorMessage}
        </p>
      )}
      {statusMessage && (
        <p className="text-xs text-[#4F6F52] dark:text-[#86B08A] bg-[#FAF5ED] dark:bg-[#221812] border border-[#4F6F52]/40 dark:border-[#86B08A]/40 rounded-[8px] p-2.5">
          {statusMessage}
        </p>
      )}

      {isOwner && (
        <>
          {/* Upload photo form */}
          <form
            onSubmit={handleUploadPhoto}
            className="rounded-[8px] border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FFFCF8] dark:bg-[#2B1E17] p-4 space-y-3"
          >
            <div className="flex items-center gap-2 text-sm font-medium text-[#332118] dark:text-[#F2E9DB]">
              <Camera className="w-4 h-4 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
              Upload cafe or menu photo
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] space-y-1">
                <span>Photo category</span>
                <select
                  value={photoCategory}
                  onChange={(e) => setPhotoCategory(e.target.value as OwnerPhotoCategory)}
                  className="w-full min-h-[38px] px-2.5 rounded-[8px] border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] text-xs text-[#332118] dark:text-[#F2E9DB]"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] space-y-1">
                <span>Image file (max 5 MB)</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
                  className="w-full text-xs text-[#332118] dark:text-[#F2E9DB] file:mr-2 file:py-1.5 file:px-2.5 file:rounded-[6px] file:border file:border-[#DFD3C3] dark:file:border-[#4A372B] file:bg-[#FAF5ED] dark:file:bg-[#221812] file:text-xs file:font-medium file:text-[#332118] dark:file:text-[#F2E9DB] cursor-pointer"
                />
              </label>
            </div>
            <label className="block text-xs text-[#6E5B4F] dark:text-[#C8B6A4] space-y-1">
              <span>Caption (optional)</span>
              <input
                type="text"
                maxLength={240}
                value={photoCaption}
                onChange={(e) => setPhotoCaption(e.target.value)}
                placeholder="Sunny patio seating, weekend brunch board, iced latte..."
                className="w-full min-h-[38px] px-3 rounded-[8px] border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] text-xs text-[#332118] dark:text-[#F2E9DB]"
              />
            </label>
            <button
              type="submit"
              disabled={uploadingPhoto || !photoFile || !user.emailVerified}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] rounded-[8px] bg-[#A85538] dark:bg-[#C86D4D] text-white text-xs font-medium hover:bg-[#8F442B] dark:hover:bg-[#B25C3E] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {uploadingPhoto ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {uploadingPhoto ? 'Uploading...' : 'Upload photo'}
            </button>
          </form>

          {/* Manage existing owner photos */}
          {ownerData.photos.length > 0 && (
            <div className="space-y-2.5">
              <h4 className="text-xs font-semibold text-[#332118] dark:text-[#F2E9DB]">
                Uploaded photos ({ownerData.photos.length})
              </h4>
              <ul className="space-y-2">
                {ownerData.photos.map((photo) => {
                  const isEditing = editingPhotoId === photo.photoId;
                  const isBusy = busyPhotoId === photo.photoId;
                  const isCover = ownerData.profile?.coverPhotoId === photo.photoId;

                  return (
                    <li
                      key={photo.photoId}
                      className="rounded-[8px] border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FFFCF8] dark:bg-[#2B1E17] p-2.5 flex gap-3 items-start"
                    >
                      <img
                        src={photo.url}
                        alt={photo.caption || photo.category}
                        className="w-16 h-14 rounded-[6px] object-cover shrink-0 bg-[#F2E9DB] dark:bg-[#221812]"
                      />
                      <div className="flex-1 min-w-0 space-y-2">
                        {isEditing ? (
                          <div className="space-y-2">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <select
                                value={editPhotoCategory}
                                onChange={(e) =>
                                  setEditPhotoCategory(e.target.value as OwnerPhotoCategory)
                                }
                                className="min-h-[34px] px-2 rounded-[6px] border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] text-xs text-[#332118] dark:text-[#F2E9DB]"
                              >
                                {CATEGORY_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                maxLength={240}
                                value={editPhotoCaption}
                                onChange={(e) => setEditPhotoCaption(e.target.value)}
                                placeholder="Caption"
                                className="min-h-[34px] px-2.5 rounded-[6px] border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] text-xs text-[#332118] dark:text-[#F2E9DB]"
                              />
                            </div>
                            <label className="inline-flex items-center gap-1.5 text-xs text-[#332118] dark:text-[#F2E9DB]">
                              <input
                                type="checkbox"
                                checked={editPhotoAsCover}
                                onChange={(e) => setEditPhotoAsCover(e.target.checked)}
                                className="accent-[#A85538] dark:accent-[#C86D4D]"
                              />
                              Use as cafe cover photo fallback
                            </label>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleSavePhotoEdit(photo)}
                                className="px-3 py-1 rounded-[6px] bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] text-xs font-medium cursor-pointer disabled:opacity-50"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingPhotoId(null)}
                                className="px-2.5 py-1 rounded-[6px] border border-[#DFD3C3] dark:border-[#4A372B] text-xs text-[#6E5B4F] dark:text-[#C8B6A4] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-medium text-[#332118] dark:text-[#F2E9DB] capitalize">
                                {photo.category}
                                {isCover ? ' · Cover' : ''}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => startEditPhoto(photo)}
                                  aria-label="Edit photo"
                                  className="p-1.5 rounded-[6px] text-[#6E5B4F] dark:text-[#C8B6A4] hover:text-[#332118] dark:hover:text-[#F2E9DB] hover:bg-[#FAF5ED] dark:hover:bg-[#221812] cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleDeletePhoto(photo)}
                                  aria-label="Delete photo"
                                  className="p-1.5 rounded-[6px] text-[#6E5B4F] dark:text-[#C8B6A4] hover:text-[#A85538] dark:hover:text-[#E08E6D] hover:bg-[#FAF5ED] dark:hover:bg-[#221812] cursor-pointer disabled:opacity-50"
                                >
                                  {isBusy ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  )}
                                </button>
                              </div>
                            </div>
                            {photo.caption && (
                              <p className="text-[11px] text-[#6E5B4F] dark:text-[#C8B6A4] truncate">{photo.caption}</p>
                            )}
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Add / edit menu item */}
          <form
            onSubmit={handleSaveMenuItem}
            className="rounded-[8px] border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FFFCF8] dark:bg-[#2B1E17] p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[#332118] dark:text-[#F2E9DB]">
                <Plus className="w-4 h-4 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
                {editingItemId ? 'Edit menu item' : 'Add menu item with price'}
              </span>
              {editingItemId && (
                <button
                  type="button"
                  onClick={resetMenuForm}
                  className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] hover:text-[#332118] dark:hover:text-[#F2E9DB] underline cursor-pointer"
                >
                  Cancel edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] space-y-1">
                <span>Category</span>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={itemCategory}
                  onChange={(e) => setItemCategory(e.target.value)}
                  placeholder="Coffee, Desserts..."
                  className="w-full min-h-[38px] px-2.5 rounded-[8px] border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] text-xs text-[#332118] dark:text-[#F2E9DB]"
                />
              </label>
              <label className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] space-y-1">
                <span>Item name</span>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  placeholder="Cappuccino"
                  className="w-full min-h-[38px] px-2.5 rounded-[8px] border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] text-xs text-[#332118] dark:text-[#F2E9DB]"
                />
              </label>
              <label className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] space-y-1">
                <span>Price</span>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={itemPrice}
                  onChange={(e) => setItemPrice(e.target.value)}
                  placeholder="₹220"
                  className="w-full min-h-[38px] px-2.5 rounded-[8px] border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] text-xs text-[#332118] dark:text-[#F2E9DB]"
                />
              </label>
            </div>

            <label className="block text-xs text-[#6E5B4F] dark:text-[#C8B6A4] space-y-1">
              <span>Description (optional)</span>
              <input
                type="text"
                maxLength={300}
                value={itemDescription}
                onChange={(e) => setItemDescription(e.target.value)}
                placeholder="Double espresso with steamed milk"
                className="w-full min-h-[38px] px-2.5 rounded-[8px] border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] text-xs text-[#332118] dark:text-[#F2E9DB]"
              />
            </label>

            <div className="space-y-1.5">
              <label className="block text-xs text-[#6E5B4F] dark:text-[#C8B6A4] space-y-1">
                <span>Dish photo (optional, max 5 MB)</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  onChange={(e) => {
                    setItemFile(e.target.files?.[0] ?? null);
                    setRemoveItemPhoto(false);
                  }}
                  className="w-full text-xs text-[#332118] dark:text-[#F2E9DB] file:mr-2 file:py-1.5 file:px-2.5 file:rounded-[6px] file:border file:border-[#DFD3C3] dark:file:border-[#4A372B] file:bg-[#FAF5ED] dark:file:bg-[#221812] file:text-xs file:font-medium file:text-[#332118] dark:file:text-[#F2E9DB] cursor-pointer"
                />
              </label>
              {editingItemId && !itemFile && (
                <label className="inline-flex items-center gap-1.5 text-xs text-[#6E5B4F] dark:text-[#C8B6A4]">
                  <input
                    type="checkbox"
                    checked={removeItemPhoto}
                    onChange={(e) => setRemoveItemPhoto(e.target.checked)}
                    className="accent-[#A85538] dark:accent-[#C86D4D]"
                  />
                  Remove existing dish photo
                </label>
              )}
            </div>

            <button
              type="submit"
              disabled={savingItem || !user.emailVerified}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] rounded-[8px] bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] text-xs font-medium hover:bg-[#241610] dark:hover:bg-[#B25C3E] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {savingItem && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              {editingItemId ? 'Save menu item' : 'Add menu item'}
            </button>
          </form>

          {/* Manage existing menu items */}
          {ownerData.menuItems.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-[#332118] dark:text-[#F2E9DB]">
                Owner menu items ({ownerData.menuItems.length})
              </h4>
              <ul className="space-y-2">
                {ownerData.menuItems.map((item) => {
                  const isBusy = busyItemId === item.itemId;
                  return (
                    <li
                      key={item.itemId}
                      className="rounded-[8px] border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FFFCF8] dark:bg-[#2B1E17] p-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {item.photoUrl && (
                          <img
                            src={item.photoUrl}
                            alt={item.name}
                            className="w-11 h-11 rounded-[6px] object-cover shrink-0 bg-[#F2E9DB] dark:bg-[#221812]"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-[#332118] dark:text-[#F2E9DB] truncate">
                            {item.name} · <span className="tabular-nums">{item.price}</span>
                          </p>
                          <p className="text-[11px] text-[#6E5B4F] dark:text-[#C8B6A4] truncate">{item.category}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditItem(item)}
                          aria-label={`Edit ${item.name}`}
                          className="p-1.5 rounded-[6px] text-[#6E5B4F] dark:text-[#C8B6A4] hover:text-[#332118] dark:hover:text-[#F2E9DB] hover:bg-[#FAF5ED] dark:hover:bg-[#221812] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteMenuItem(item)}
                          aria-label={`Delete ${item.name}`}
                          className="p-1.5 rounded-[6px] text-[#6E5B4F] dark:text-[#C8B6A4] hover:text-[#A85538] dark:hover:text-[#E08E6D] hover:bg-[#FAF5ED] dark:hover:bg-[#221812] cursor-pointer disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
