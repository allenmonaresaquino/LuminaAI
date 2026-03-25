import React, { useState, useEffect } from 'react';
import { auth, db, loginWithGoogle, logout } from './firebase';
import { onAuthStateChanged, User } from 'firebase/auth';
import { collection, query, where, orderBy, onSnapshot, addDoc, serverTimestamp, doc, setDoc } from 'firebase/firestore';
import { motion, AnimatePresence } from 'motion/react';
import { Upload, Image as ImageIcon, Sparkles, History, LogOut, LogIn, Loader2, Check, Download, Trash2 } from 'lucide-react';
import { useDropzone } from 'react-dropzone';
import { Toaster, toast } from 'sonner';
import { get, set, del } from 'idb-keyval';
import { cn } from './lib/utils';
import { FilterType, EnhancedImage } from './types';
import { enhanceImage } from './services/geminiService';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [hasApiKey, setHasApiKey] = useState<boolean>(false);
  const [loading, setLoading] = useState(true);
  const [enhancing, setEnhancing] = useState(false);
  const [originalImage, setOriginalImage] = useState<string | null>(null);
  const [enhancedImage, setEnhancedImage] = useState<string | null>(null);
  const [selectedFilter, setSelectedFilter] = useState<FilterType>('cinematic');
  const [history, setHistory] = useState<EnhancedImage[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [enlargedImage, setEnlargedImage] = useState<string | null>(null);

  useEffect(() => {
    const checkApiKey = async () => {
      if (window.aistudio?.hasSelectedApiKey) {
        const hasKey = await window.aistudio.hasSelectedApiKey();
        setHasApiKey(hasKey);
      } else {
        // Fallback for local development or if the API is not available
        setHasApiKey(true);
      }
    };

    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
      if (u) {
        checkApiKey();
        // Create/Update user profile
        setDoc(doc(db, 'users', u.uid), {
          uid: u.uid,
          email: u.email,
          displayName: u.displayName,
          photoURL: u.photoURL,
          createdAt: new Date().toISOString()
        }, { merge: true });
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) return;
    const q = query(
      collection(db, 'images'),
      where('userId', '==', user.uid),
      orderBy('createdAt', 'desc')
    );
    const unsubscribe = onSnapshot(q, async (snapshot) => {
      const imagesMetadata = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as EnhancedImage));
      
      // Fetch image data from IndexedDB for each item
      const imagesWithData = await Promise.all(imagesMetadata.map(async (item) => {
        try {
          const imageData = await get(`image_data_${item.id}`);
          if (imageData) {
            return { 
              ...item, 
              originalUrl: imageData.originalUrl, 
              enhancedUrl: imageData.enhancedUrl 
            };
          }
          return item;
        } catch (e) {
          console.error('Failed to load image from IndexedDB:', e);
          return item;
        }
      }));

      setHistory(imagesWithData.filter(img => img.enhancedUrl));
    });
    return () => unsubscribe();
  }, [user]);

  const onDrop = (acceptedFiles: File[]) => {
    const file = acceptedFiles[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = () => {
        setOriginalImage(reader.result as string);
        setEnhancedImage(null);
      };
      reader.readAsDataURL(file);
    }
  };

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { 'image/*': [] },
    multiple: false
  } as any);

  const handleOpenKeyDialog = async () => {
    if (window.aistudio?.openSelectKey) {
      await window.aistudio.openSelectKey();
      setHasApiKey(true);
    }
  };

  const handleEnhance = async () => {
    if (!originalImage || !user) return;
    if (!hasApiKey) {
      toast.error('Please select an API key first.');
      handleOpenKeyDialog();
      return;
    }
    setEnhancing(true);
    try {
      const result = await enhanceImage(originalImage, selectedFilter);
      setEnhancedImage(result);
      
      // Save metadata to Firestore (no base64 strings)
      const docRef = await addDoc(collection(db, 'images'), {
        userId: user.uid,
        filter: selectedFilter,
        prompt: `Enhanced with ${selectedFilter} filter`,
        createdAt: new Date().toISOString()
      });

      // Save large image data to IndexedDB
      await set(`image_data_${docRef.id}`, {
        originalUrl: originalImage,
        enhancedUrl: result
      });
      
      toast.success('Image enhanced successfully!');
    } catch (error: any) {
      console.error(error);
      if (error.message?.includes('Requested entity was not found')) {
        toast.error('API key session expired. Please re-select your key.');
        setHasApiKey(false);
        handleOpenKeyDialog();
      } else {
        toast.error('Failed to enhance image. Please try again.');
      }
    } finally {
      setEnhancing(false);
    }
  };

  const deleteHistoryItem = async (id: string) => {
    if (!id) return;
    try {
      await del(`image_data_${id}`);
      // Note: Firestore deletion should be handled via a button if needed, 
      // but for now we just clean up local storage if we can.
      toast.success('Local history item cleaned up');
    } catch (e) {
      console.error(e);
    }
  };

  const downloadImage = (url: string, name: string) => {
    const link = document.createElement('a');
    link.href = url;
    link.download = `${name}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleLogin = async () => {
    try {
      await loginWithGoogle();
    } catch (error: any) {
      console.error('Login error:', error);
      if (error.code === 'auth/popup-closed-by-user') {
        toast.error('Sign-in popup was closed before completion.');
      } else if (error.code === 'auth/unauthorized-domain') {
        toast.error('This domain is not authorized for sign-in. Please add it to your Firebase Console.');
      } else {
        toast.error('Failed to sign in. Please try again.');
      }
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-white animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#050505] text-white font-sans selection:bg-orange-500/30">
      <Toaster position="top-center" theme="dark" />
      
      {/* Header */}
      <header className="border-b border-white/10 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-6 h-20 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-orange-500 rounded-xl flex items-center justify-center rotate-3">
              <Sparkles className="w-6 h-6 text-black" />
            </div>
            <h1 className="text-2xl font-bold tracking-tighter">LUMINA AI</h1>
          </div>
          
          <div className="flex items-center gap-4">
            {user ? (
              <>
                <button 
                  onClick={() => setShowHistory(!showHistory)}
                  className="p-2 hover:bg-white/5 rounded-full transition-colors relative"
                >
                  <History className="w-6 h-6" />
                  {history.length > 0 && (
                    <span className="absolute top-0 right-0 w-2 h-2 bg-orange-500 rounded-full" />
                  )}
                </button>
                <div className="flex items-center gap-3 pl-4 border-l border-white/10">
                  <img src={user.photoURL || ''} alt="" className="w-8 h-8 rounded-full border border-white/20" />
                  <button onClick={logout} className="p-2 hover:bg-white/5 rounded-full transition-colors">
                    <LogOut className="w-5 h-5 text-gray-400" />
                  </button>
                </div>
              </>
            ) : (
              <button 
                onClick={handleLogin}
                className="flex items-center gap-2 bg-white text-black px-6 py-2.5 rounded-full font-semibold hover:bg-gray-200 transition-all active:scale-95"
              >
                <LogIn className="w-5 h-5" />
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-12">
        {!user ? (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="max-w-2xl"
            >
              <h2 className="text-6xl md:text-8xl font-bold tracking-tighter mb-8 leading-none">
                CINEMATIC <span className="text-orange-500">VISION</span> FOR EVERY PHOTO.
              </h2>
              <p className="text-xl text-gray-400 mb-12">
                Professional-grade AI enhancement. Transform your memories into cinematic masterpieces with a single click.
              </p>
              <button 
                onClick={handleLogin}
                className="bg-orange-500 text-black px-12 py-5 rounded-full text-xl font-bold hover:bg-orange-400 transition-all shadow-[0_0_40px_rgba(249,115,22,0.3)] active:scale-95"
              >
                Get Started Now
              </button>
            </motion.div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
            {/* Left Column: Controls */}
            <div className="lg:col-span-4 space-y-8">
              <section className="space-y-4">
                <h3 className="text-sm font-semibold uppercase tracking-widest text-gray-500">1. Upload Image</h3>
                <div 
                  {...getRootProps()} 
                  className={cn(
                    "border-2 border-dashed rounded-3xl p-12 text-center cursor-pointer transition-all",
                    isDragActive ? "border-orange-500 bg-orange-500/5" : "border-white/10 hover:border-white/30 bg-white/5",
                    originalImage && "border-green-500/50 bg-green-500/5"
                  )}
                >
                  <input {...getInputProps()} />
                  {originalImage ? (
                    <div className="flex flex-col items-center gap-2">
                      <Check className="w-10 h-10 text-green-500" />
                      <p className="font-medium">Image Selected</p>
                      <p className="text-xs text-gray-500">Click to change</p>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-4">
                      <Upload className="w-10 h-10 text-gray-400" />
                      <p className="text-gray-400">Drag & drop or click to upload</p>
                    </div>
                  )}
                </div>
              </section>

              <section className="space-y-4">
                <h3 className="text-sm font-semibold uppercase tracking-widest text-gray-500">2. Select Filter</h3>
                <div className="grid grid-cols-2 gap-3">
                  {(['cinematic', 'aesthetic', 'retro', 'ethereal'] as FilterType[]).map((filter) => (
                    <button
                      key={filter}
                      onClick={() => setSelectedFilter(filter)}
                      className={cn(
                        "px-4 py-4 rounded-2xl border transition-all text-sm font-medium capitalize",
                        selectedFilter === filter 
                          ? "bg-orange-500 border-orange-500 text-black shadow-[0_0_20px_rgba(249,115,22,0.2)]" 
                          : "bg-white/5 border-white/10 text-gray-400 hover:border-white/30"
                      )}
                    >
                      {filter}
                    </button>
                  ))}
                </div>
              </section>

              <button
                onClick={handleEnhance}
                disabled={!originalImage || enhancing}
                className="w-full bg-white text-black py-5 rounded-2xl font-bold text-lg flex items-center justify-center gap-3 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-200 transition-all active:scale-95"
              >
                {enhancing ? (
                  <>
                    <Loader2 className="w-6 h-6 animate-spin" />
                    Enhancing...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-6 h-6" />
                    Enhance Image
                  </>
                )}
              </button>

              {!hasApiKey && user && (
                <div className="p-6 bg-orange-500/10 border border-orange-500/30 rounded-3xl space-y-4">
                  <div className="flex items-center gap-3 text-orange-500">
                    <Sparkles className="w-5 h-5" />
                    <p className="text-sm font-bold uppercase tracking-wider">API Key Required</p>
                  </div>
                  <p className="text-sm text-gray-400">
                    This model requires a paid Gemini API key. Please select your key to continue.
                    <a href="https://ai.google.dev/gemini-api/docs/billing" target="_blank" rel="noopener noreferrer" className="block mt-2 text-orange-500 hover:underline">
                      Learn about billing →
                    </a>
                  </p>
                  <button
                    onClick={handleOpenKeyDialog}
                    className="w-full bg-orange-500 text-black py-3 rounded-xl font-bold text-sm hover:bg-orange-400 transition-all"
                  >
                    Select API Key
                  </button>
                </div>
              )}
            </div>

            {/* Right Column: Preview */}
            <div className="lg:col-span-8">
              <div className="bg-white/5 border border-white/10 rounded-[40px] p-8 min-h-[600px] flex flex-col">
                <div className="flex items-center justify-between mb-8">
                  <h3 className="text-xl font-bold">Preview</h3>
                </div>

                <div className="flex-1 flex flex-col gap-8">
                  {!originalImage ? (
                    <div className="flex-1 flex items-center justify-center relative overflow-hidden rounded-3xl bg-black/40 min-h-[400px]">
                      <div className="text-center space-y-4 opacity-20">
                        <ImageIcon className="w-24 h-24 mx-auto" />
                        <p className="text-xl font-medium">No image uploaded yet</p>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-8">
                      <div className="relative group max-w-md mx-auto aspect-video rounded-3xl overflow-hidden border border-white/10">
                        <img src={originalImage} alt="Original" className="w-full h-full object-cover" />
                        <span className="absolute top-4 left-4 bg-black/60 backdrop-blur-md px-3 py-1 rounded-full text-xs font-bold uppercase tracking-widest">Original</span>
                      </div>

                      <div className="max-w-2xl mx-auto w-full">
                        {enhancing ? (
                          <div className="aspect-square bg-white/5 rounded-[32px] flex flex-col items-center justify-center gap-4 border border-white/10">
                            <Loader2 className="w-12 h-12 text-orange-500 animate-spin" />
                            <p className="text-sm text-gray-500 animate-pulse">AI is working its magic...</p>
                          </div>
                        ) : enhancedImage ? (
                          <div className="flex flex-col gap-4">
                            <div 
                              className="relative aspect-square bg-white/5 rounded-[32px] overflow-hidden border border-white/10 cursor-zoom-in group"
                              onClick={() => setEnlargedImage(enhancedImage)}
                            >
                              <img src={enhancedImage} alt="Enhanced" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" />
                              <span className="absolute top-6 left-6 bg-orange-500 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest text-black">Enhanced</span>
                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                <p className="text-sm font-bold uppercase tracking-widest">Click to Enlarge</p>
                              </div>
                            </div>
                            <button 
                              onClick={() => downloadImage(enhancedImage, `lumina-${selectedFilter}`)}
                              className="flex items-center justify-center gap-2 bg-white text-black py-4 rounded-2xl font-bold hover:scale-[1.02] transition-all active:scale-95 shadow-lg shadow-black/20"
                            >
                              <Download className="w-5 h-5" />
                              Download Enhancement
                            </button>
                          </div>
                        ) : (
                          <div className="py-24 text-center border border-dashed border-white/10 rounded-[32px] opacity-20">
                            <p className="text-lg italic">Enhanced variation will appear here</p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* History Sidebar */}
      <AnimatePresence>
        {showHistory && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowHistory(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[60]"
            />
            <motion.div 
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              className="fixed top-0 right-0 h-full w-full max-w-md bg-[#0a0a0a] border-l border-white/10 z-[70] p-8 overflow-y-auto"
            >
              <div className="flex items-center justify-between mb-12">
                <h2 className="text-3xl font-bold tracking-tighter">HISTORY</h2>
                <button onClick={() => setShowHistory(false)} className="p-2 hover:bg-white/5 rounded-full">
                  <LogOut className="w-6 h-6 rotate-180" />
                </button>
              </div>

              <div className="space-y-8">
                {history.length === 0 ? (
                  <div className="text-center py-24 opacity-20">
                    <History className="w-16 h-16 mx-auto mb-4" />
                    <p>No history yet</p>
                  </div>
                ) : (
                  history.map((item) => (
                    <div key={item.id} className="group space-y-4 bg-white/5 p-4 rounded-[32px] border border-white/10">
                      <div className="relative aspect-square rounded-2xl overflow-hidden border border-white/10 group/item cursor-zoom-in" onClick={() => item.enhancedUrl && setEnlargedImage(item.enhancedUrl)}>
                        {item.enhancedUrl ? (
                          <>
                            <img src={item.enhancedUrl} alt="" className="w-full h-full object-cover" />
                            <div className="absolute inset-0 bg-black/60 opacity-0 group-hover/item:opacity-100 transition-opacity flex items-center justify-center">
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  downloadImage(item.enhancedUrl!, `lumina-${item.filter}`);
                                }}
                                className="p-2 bg-white text-black rounded-full hover:scale-110 transition-transform"
                              >
                                <Download className="w-4 h-4" />
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="w-full h-full bg-white/5 flex items-center justify-center text-center p-4 text-[10px] text-gray-500 italic">
                            Image data not available on this device
                          </div>
                        )}
                      </div>
                      <div className="flex items-center justify-between px-2">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-orange-500">{item.filter}</span>
                        <p className="text-[10px] text-gray-500">{new Date(item.createdAt).toLocaleDateString()}</p>
                      </div>
                      {item.enhancedUrl && (
                        <div className="pt-2 border-t border-white/5">
                          <button 
                            onClick={() => downloadImage(item.enhancedUrl!, `lumina-${item.filter}`)}
                            className="w-full flex items-center justify-center gap-1 bg-white/10 hover:bg-white/20 text-[10px] font-bold py-2 rounded-xl transition-colors"
                          >
                            <Download className="w-3 h-3" />
                            Download
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Enlarge Modal */}
      <AnimatePresence>
        {enlargedImage && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setEnlargedImage(null)}
              className="fixed inset-0 bg-black/95 backdrop-blur-xl z-[100] flex items-center justify-center p-4 md:p-12"
            >
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="relative max-w-5xl w-full h-full flex flex-col items-center justify-center gap-8"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="relative w-full h-full flex items-center justify-center overflow-hidden rounded-3xl border border-white/10">
                  <img src={enlargedImage} alt="Enlarged" className="max-w-full max-h-full object-contain" />
                </div>
                <div className="flex items-center gap-4">
                  <button 
                    onClick={() => downloadImage(enlargedImage, 'lumina-enlarged')}
                    className="flex items-center gap-2 bg-white text-black px-8 py-4 rounded-2xl font-bold hover:scale-105 transition-transform"
                  >
                    <Download className="w-5 h-5" />
                    Download
                  </button>
                  <button 
                    onClick={() => setEnlargedImage(null)}
                    className="flex items-center gap-2 bg-white/10 hover:bg-white/20 px-8 py-4 rounded-2xl font-bold transition-transform"
                  >
                    Close
                  </button>
                </div>
              </motion.div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Footer */}
      <footer className="max-w-7xl mx-auto px-6 py-12 border-t border-white/10">
        <div className="flex flex-col md:flex-row items-center justify-between gap-8">
          <div className="flex items-center gap-3 opacity-50">
            <Sparkles className="w-5 h-5" />
            <p className="text-sm font-medium tracking-widest uppercase">Lumina AI © 2026</p>
          </div>
          <div className="text-center md:text-right">
            <p className="text-gray-500 text-sm italic">by Allen Aquino</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
