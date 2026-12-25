import React, { useEffect, useMemo, useState } from 'react';
import { supabase, isSupabaseConfigured } from './lib/supabase';
import AdvanceSearch from './AdvanceSearch';
import InvoiceImport from './InvoiceImport';
import QuotationAnalyser from './QuotationAnalyser';
import { Search, LayoutDashboard, Building2, ClipboardList, LogOut, Plus, RefreshCw, MapPin, PackageSearch, IndianRupee, Clock3, Menu, X, Trash2, ShieldCheck, UserCheck, HardDrive } from 'lucide-react';

const money = (v) => v == null || v === '' ? '—' : new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(Number(v));
const dateLabel = (v) => v ? new Date(v).toLocaleDateString('en-IN') : '—';

function AuthScreen() {
  const [mode,setMode] = useState('login');
  const [email,setEmail] = useState('');
  const [password,setPassword] = useState('');
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  async function submit(e) {
    e.preventDefault(); setBusy(true); setMessage('');
    try {
      const result = mode === 'login'
        ? await supabase.auth.signInWithPassword({email,password})
        : await supabase.auth.signUp({email,password,options:{emailRedirectTo:window.location.origin}});
      if (result.error) throw result.error;
      setMessage(mode === 'signup' ? 'Account created. Check your email if confirmation is enabled, then sign in.' : 'Signed in.');
    } catch (err) {
      setMessage(err?.message || 'Authentication failed. Please check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }
  return <main className="auth-shell"><section className="auth-card">
    <div className="brand-mark">SD</div><p className="eyebrow">INDUSTRIAL PROCUREMENT WORKSPACE</p>
    <h1>Supplier Data Agent</h1><p className="muted">Your supplier directory and purchase history, in one place.</p>
    <div className="tabs"><button className={mode==='login'?'active':''} onClick={()=>setMode('login')}>Sign in</button><button className={mode==='signup'?'active':''} onClick={()=>setMode('signup')}>Create account</button></div>
    <form onSubmit={submit} className="stack"><label>Email<input type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@company.com"/></label><label>Password<input type="password" minLength="6" required value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 6 characters"/></label><button className="primary full" disabled={busy}>{busy?'Please wait…':mode==='login'?'Sign in':'Create account'}</button></form>
    {message && <p className="notice">{message}</p>}
    <p className="tiny muted">New accounts require administrator approval before accessing the company workspace.</p>
  </section></main>;
}

function App() {
  const [session,setSession] = useState(null);
  const [workspaceMembership,setWorkspaceMembership] = useState(null);
  const [membershipLoading,setMembershipLoading] = useState(true);
  const [workspaceUsers,setWorkspaceUsers] = useState([]);
  const [usersLoading,setUsersLoading] = useState(false);
  const [storageUsage,setStorageUsage] = useState(null);
  const [storageLoading,setStorageLoading] = useState(false);
  const [storageError,setStorageError] = useState('');
  const [authLoading,setAuthLoading] = useState(true);
  const [page,setPage] = useState('overview');
  const [suppliers,setSuppliers] = useState([]);
  const [purchases,setPurchases] = useState([]);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState('');
  const [query,setQuery] = useState('');
  const [showSupplier,setShowSupplier] = useState(false);
  const [showPurchase,setShowPurchase] = useState(false);
  const [mobileNav,setMobileNav] = useState(false);
  const [editingSupplier,setEditingSupplier]=useState(null),[editingPurchase,setEditingPurchase]=useState(null),[historyRecord,setHistoryRecord]=useState(null),[historyRows,setHistoryRows]=useState([]),[historyLoading,setHistoryLoading]=useState(false);
  const [supplierTypeFilter,setSupplierTypeFilter]=useState('All types'),[purchaseMonth,setPurchaseMonth]=useState(''),[purchaseSupplier,setPurchaseSupplier]=useState('All suppliers'),[purchaseFrom,setPurchaseFrom]=useState(''),[purchaseTo,setPurchaseTo]=useState('');
  const [webQuery,setWebQuery] = useState('');
  const [webResults,setWebResults] = useState([]);
  const [webLoading,setWebLoading] = useState(false);
  const [webError,setWebError] = useState('');
  const [webSearched,setWebSearched] = useState(false);
  const [supplierForm,setSupplierForm] = useState({supplier_name:'',supplier_type:'Distributor',contact_person:'',phone:'',email:'',website:'',address:'',city:'Coimbatore',state:'Tamil Nadu',pincode:'',notes:''});
  const [purchaseForm,setPurchaseForm] = useState({supplier_id:'',supplier_name:'',purchase_date:new Date().toISOString().slice(0,10),item_description:'',specification:'',quantity:'1',unit:'Nos',unit_rate:'',gst_percent:'18',po_number:'',invoice_number:'',lead_time_days:'',remarks:''});

  useEffect(()=>{
    if (!supabase) { setAuthLoading(false); return; }
    supabase.auth.getSession().then(({data})=>{setSession(data.session);setAuthLoading(false);});
    const {data:{subscription}} = supabase.auth.onAuthStateChange((_event,next)=>setSession(next));
    return ()=>subscription.unsubscribe();
  },[]);

  async function loadData() {
    if (!supabase || !session || workspaceMembership?.status !== 'approved') return;
    setLoading(true); setError('');
    const [s,p] = await Promise.all([
      supabase.from('suppliers').select('*').order('supplier_name'),
      (async () => {
        const all = [];
        for (let offset = 0; ; offset += 500) {
          const page = await supabase.from('purchases').select('*, suppliers(supplier_name)').order('purchase_date',{ascending:false}).range(offset, offset + 499);
          if (page.error) return page;
          all.push(...(page.data || []));
          if (!page.data || page.data.length < 500) return {data:all,error:null};
        }
      })()
    ]);
    if (s.error) setError(s.error.message);
    else setSuppliers(s.data || []);
    if (p.error) setError(p.error.message);
    else setPurchases(p.data || []);
    setLoading(false);
  }
  useEffect(()=>{
    let active=true;
    async function loadMembership(){
      if(!session?.user){setWorkspaceMembership(null);setMembershipLoading(false);return;}
      setMembershipLoading(true);
      const {data,error}=await supabase.from('workspace_memberships').select('id,email,role,status,requested_at').eq('user_id',session.user.id).maybeSingle();
      if(active){setWorkspaceMembership(error?null:data);setMembershipLoading(false);}
    }
    loadMembership();
    return ()=>{active=false;};
  },[session]);
  useEffect(()=>{if(workspaceMembership?.status==='approved'){loadData();loadStorageUsage();}},[session,workspaceMembership?.status]);
  async function loadStorageUsage(){
    setStorageLoading(true);setStorageError('');
    const {data,error}=await supabase.rpc('workspace_storage_usage');
    if(error)setStorageError(error.message);
    else setStorageUsage(Array.isArray(data)?data[0]:data);
    setStorageLoading(false);
  }

  const filteredSuppliers=useMemo(()=>suppliers.filter(s=>[s.supplier_name,s.supplier_type,s.city,s.address,s.notes].join(' ').toLowerCase().includes(query.toLowerCase())&&(supplierTypeFilter==='All types'||s.supplier_type===supplierTypeFilter)),[suppliers,query,supplierTypeFilter]);
  const filteredPurchases=useMemo(()=>purchases.filter(p=>{const d=p.purchase_date||'';return [p.item_description,p.specification,p.suppliers?.supplier_name,p.po_number,p.invoice_number].join(' ').toLowerCase().includes(query.toLowerCase())&&(!purchaseMonth||d.slice(0,7)===purchaseMonth)&&(purchaseSupplier==='All suppliers'||p.supplier_id===purchaseSupplier)&&(!purchaseFrom||d>=purchaseFrom)&&(!purchaseTo||d<=purchaseTo)}),[purchases,query,purchaseMonth,purchaseSupplier,purchaseFrom,purchaseTo]);
  const spend = purchases.reduce((n,p)=>n+Number(p.total_amount ?? Number(p.quantity||0)*Number(p.unit_rate||0)*(1+Number(p.gst_percent||0)/100)),0);
  const latest = purchases[0];

  async function searchSuppliers(e) {
    e?.preventDefault();
    const term=webQuery.trim();
    if (!term) return;
    setWebLoading(true); setWebError(''); setWebResults([]); setWebSearched(true);
    try {
      const {data:{session:activeSession}}=await supabase.auth.getSession();
      const response=await fetch('/api/supplier-search',{
        method:'POST',
        headers:{'Content-Type':'application/json','Authorization':'Bearer '+(activeSession?.access_token||'')},
        body:JSON.stringify({query:term})
      });
      const payload=await response.json();
      if(!response.ok) throw new Error(payload.error||'Supplier search failed.');
      setWebResults(payload.results||[]);
    } catch(err) { setWebError(err.message||'Could not search suppliers.'); }
    finally { setWebLoading(false); }
  }

  const familiarSuppliers = useMemo(() => {
    const normalize = (value) => String(value || '').toLowerCase().replace(/(\d)\s+(mm|cm|inch|in)\b/g,'$1$2').replace(/[^a-z0-9]+/g,' ').trim();
    const terms = normalize(webQuery).split(/\s+/).filter(t => t.length > 1);
    if (!terms.length) return [];
    return suppliers.map(s => {
      const supplierText = normalize([s.supplier_name,s.supplier_type,s.city,s.address,s.notes].join(' '));
      const related = purchases.filter(p => p.supplier_id === s.id).filter(p => {
        const itemText = normalize([p.item_description,p.specification,p.remarks].join(' '));
        return terms.some(t => itemText.includes(t));
      });
      const supplierScore = terms.filter(t => supplierText.includes(t)).length;
      if (!related.length && supplierScore === 0) return null;
      const latestPurchase = related.sort((a,b) => new Date(b.purchase_date)-new Date(a.purchase_date))[0] || purchases.filter(p=>p.supplier_id===s.id).sort((a,b)=>new Date(b.purchase_date)-new Date(a.purchase_date))[0] || null;
      return { ...s, relatedPurchases: related, latestPurchase, matchedBy: related.length ? 'Purchase history' : 'Supplier register' };
    }).filter(Boolean).sort((a,b) => (b.relatedPurchases.length-a.relatedPurchases.length) || a.supplier_name.localeCompare(b.supplier_name));
  }, [webQuery,suppliers,purchases]);

  function openSupplierEdit(s){setEditingSupplier(s);setSupplierForm({supplier_name:s.supplier_name||'',supplier_type:s.supplier_type||'Distributor',contact_person:s.contact_person||'',phone:s.phone||'',email:s.email||'',website:s.website||'',address:s.address||'',city:s.city||'Coimbatore',state:s.state||'Tamil Nadu',pincode:s.pincode||'',notes:s.notes||''});setShowSupplier(true)}
  function openPurchaseEdit(p){setEditingPurchase(p);setPurchaseForm({supplier_id:p.supplier_id||'',supplier_name:p.suppliers?.supplier_name||'',purchase_date:p.purchase_date||new Date().toISOString().slice(0,10),item_description:p.item_description||'',specification:p.specification||'',quantity:String(p.quantity??1),unit:p.unit||'Nos',unit_rate:String(p.unit_rate??''),gst_percent:String(p.gst_percent??0),po_number:p.po_number||'',invoice_number:p.invoice_number||'',lead_time_days:p.lead_time_days==null?'':String(p.lead_time_days),remarks:p.remarks||''});setShowPurchase(true)}
  async function addSupplier(e){e.preventDefault();setError('');const result=editingSupplier?await supabase.from('suppliers').update(supplierForm).eq('id',editingSupplier.id):await supabase.from('suppliers').insert(supplierForm);if(result.error){setError(result.error.message);return}setShowSupplier(false);setEditingSupplier(null);setSupplierForm({supplier_name:'',supplier_type:'Distributor',contact_person:'',phone:'',email:'',website:'',address:'',city:'Coimbatore',state:'Tamil Nadu',pincode:'',notes:''});loadData()}
  async function addPurchase(e) {
    e.preventDefault(); setError('');
    let supplierId = purchaseForm.supplier_id || null;
    const supplierName = purchaseForm.supplier_name.trim();
    if (supplierName && !supplierId) {
      const existing = suppliers.find(s => s.supplier_name.trim().toLowerCase() === supplierName.toLowerCase());
      if (existing) supplierId = existing.id;
      else {
        const { data: created, error: supplierError } = await supabase.from('suppliers').insert({supplier_name:supplierName, supplier_type:'Other', city:'Coimbatore', state:'Tamil Nadu'}).select('id').single();
        if (supplierError) { setError('Could not save supplier: ' + supplierError.message); return; }
        supplierId = created.id;
      }
    }
    const qty=Number(purchaseForm.quantity), rate=Number(purchaseForm.unit_rate), gst=Number(purchaseForm.gst_percent||0);
    const {supplier_name, ...purchaseFields} = purchaseForm;
    const row={...purchaseFields,supplier_id:supplierId,quantity:qty,unit_rate:rate,gst_percent:gst,total_amount:qty*rate*(1+gst/100),lead_time_days:purchaseForm.lead_time_days?Number(purchaseForm.lead_time_days):null};
    const result=editingPurchase?await supabase.from('purchases').update(row).eq('id',editingPurchase.id):await supabase.from('purchases').insert(row);if(result.error){setError(result.error.message);return}setShowPurchase(false);setEditingPurchase(null);setPurchaseForm({supplier_id:'',supplier_name:'',purchase_date:new Date().toISOString().slice(0,10),item_description:'',specification:'',quantity:'1',unit:'Nos',unit_rate:'',gst_percent:'18',po_number:'',invoice_number:'',lead_time_days:'',remarks:''});loadData();
  }
  async function openHistory(tableName,record){setHistoryRecord({tableName,record});setHistoryRows([]);setHistoryLoading(true);const {data,error}=await supabase.from('record_change_history').select('*').eq('table_name',tableName).eq('record_id',record.id).order('changed_at',{ascending:false});if(error)setError(error.message);else setHistoryRows(data||[]);setHistoryLoading(false)}

  async function deletePurchase(p){
    if(!window.confirm('Delete this purchase history entry? This action cannot be undone.'))return;
    setError('');
    const {error:deleteError}=await supabase.from('purchases').delete().eq('id',p.id);
    if(deleteError){setError('Could not delete purchase: '+deleteError.message);return;}
    setPurchases(current=>current.filter(x=>x.id!==p.id));
  }
  async function deleteSupplier(s){
    const linked=purchases.filter(p=>p.supplier_id===s.id).length;
    if(linked){setError('Cannot delete '+s.supplier_name+': '+linked+' purchase record(s) are linked. Delete or reassign them first.');return;}
    if(!window.confirm('Delete supplier '+s.supplier_name+'? This action cannot be undone.'))return;
    setError('');
    const {error:deleteError}=await supabase.from('suppliers').delete().eq('id',s.id);
    if(deleteError){setError('Could not delete supplier: '+deleteError.message);return;}
    setSuppliers(current=>current.filter(x=>x.id!==s.id));
  }

  async function signOut(){await supabase.auth.signOut();}
  async function loadWorkspaceUsers(){
    if(workspaceMembership?.role!=='admin')return;
    setUsersLoading(true);
    const {data,error}=await supabase.from('workspace_memberships').select('id,user_id,email,role,status,requested_at,reviewed_at').order('requested_at',{ascending:false});
    if(error)setError(error.message);else setWorkspaceUsers(data||[]);
    setUsersLoading(false);
  }
  async function reviewWorkspaceUser(member,status){
    const {data:{user}}=await supabase.auth.getUser();
    const {error}=await supabase.from('workspace_memberships').update({status,reviewed_at:new Date().toISOString(),reviewed_by:user.id}).eq('id',member.id);
    if(error){setError(error.message);return;}
    await loadWorkspaceUsers();
  }
  async function deleteWorkspaceApprovalHistory(member){
    if(workspaceMembership?.role!=='admin')return;
    if(member.role==='admin'||member.status==='approved'){
      setError('Revoke a member before deleting their approval history. Admin accounts cannot be deleted here.');
      return;
    }
    const confirmed=window.confirm('Permanently delete the approval record for '+member.email+'? This removes the request/status history and cannot be undone.');
    if(!confirmed)return;
    setError('');
    const {error}=await supabase.from('workspace_memberships').delete().eq('id',member.id);
    if(error){setError('Could not delete approval history: '+error.message);return;}
    setWorkspaceUsers(current=>current.filter(u=>u.id!==member.id));
  }
  useEffect(()=>{if(page==='admin'&&workspaceMembership?.role==='admin')loadWorkspaceUsers();},[page,workspaceMembership?.role]);

  if (!isSupabaseConfigured) return <div className="setup-screen"><div className="setup-card"><div className="brand-mark">SD</div><p className="eyebrow">ONE-TIME SETUP REQUIRED</p><h1>Connect your Supabase project</h1><p>Add the two Vite environment variables in your Cloudflare Pages project, then trigger a new deployment.</p><code>VITE_SUPABASE_URL</code><code>VITE_SUPABASE_ANON_KEY</code><p className="muted tiny">Use the Project URL and publishable (or legacy anon) key. Never use the service-role key in a browser app.</p></div></div>;
  if (authLoading) return <div className="loading-screen">Loading Supplier Data Agent…</div>;
  if (!session) return <AuthScreen />;
  if (membershipLoading) return <div className="loading-screen">Checking company workspace access…</div>;
  if (!workspaceMembership || workspaceMembership.status !== 'approved') return <main className="auth-shell"><section className="auth-card"><div className="brand-mark">SD</div><p className="eyebrow">BOATLOAD MINDS / PROCUREMENT WORKSPACE</p><h1>Access approval required</h1><p className="muted">{workspaceMembership?.status==='rejected'?'Your access request was not approved. Contact the workspace administrator.':workspaceMembership?.status==='revoked'?'Your workspace access has been revoked. Contact the administrator.':'Your account has been created. The administrator must approve your access before you can view company supplier and purchase data.'}</p><p><strong>{session.user.email}</strong></p><button className="secondary full" onClick={signOut}>Sign out</button></section></main>;

  const nav = [{id:'overview',label:'Overview',icon:LayoutDashboard},{id:'suppliers',label:'Suppliers',icon:Building2},{id:'purchases',label:'Purchase register',icon:ClipboardList},{id:'websearch',label:'AI supplier search',icon:PackageSearch},{id:'advancesearch',label:'Advance AI Search',icon:PackageSearch},{id:'quotations',label:'AI Quotation Analyser',icon:IndianRupee},...(workspaceMembership.role==='admin'?[{id:'admin',label:'User approvals',icon:ShieldCheck}]:[])];
  return <div className="app-shell">
    <aside className={mobileNav?'sidebar open':'sidebar'}><div className="sidebar-brand"><div className="brand-mark small">SD</div><div><strong>Supplier Data Agent</strong><span>PROCUREMENT DESK</span></div><button className="icon-btn mobile-close" onClick={()=>setMobileNav(false)}><X size={18}/></button></div>
      <div className="workspace-label">WORKSPACE</div>{nav.map(n=><button key={n.id} className={'nav-link '+(page===n.id?'selected':'')} onClick={()=>{setPage(n.id);setMobileNav(false);setQuery('');}}><n.icon size={18}/>{n.label}</button>)}
      <div className="sidebar-bottom"><div className="location-chip"><MapPin size={15}/> Coimbatore, Tamil Nadu</div><button className="nav-link" onClick={signOut}><LogOut size={17}/> Sign out</button></div>
    </aside>
    {mobileNav && <button className="scrim" onClick={()=>setMobileNav(false)} aria-label="Close navigation"/>}
    <main className="main-area"><header className="topbar"><button className="icon-btn mobile-menu" onClick={()=>setMobileNav(true)}><Menu/></button><div className="breadcrumb">Procurement <span>/</span> {nav.find(n=>n.id===page)?.label}</div><div className="top-actions"><span className="user-email">{session.user.email}</span><button className="icon-btn" title="Refresh data" onClick={loadData}><RefreshCw size={17}/></button></div></header>
      <div className="content">
        <div className="page-heading"><div><p className="eyebrow">SUPPLIER DATA AGENT / COIMBATORE</p><h1>{page==='overview'?'Procurement overview':page==='suppliers'?'Supplier directory':page==='purchases'?'Purchase register':page==='advancesearch'?'Advance AI Search':page==='quotations'?'AI Quotation Analyser':page==='admin'?'User approvals':'Find suppliers across the web'}</h1><p className="muted">{page==='overview'?'A clear view of your supplier network and buying history.':page==='suppliers'?'Manage manufacturers, dealers, distributors and job-work vendors.':page==='purchases'?'Record purchases and compare your historical buying rates.':page==='advancesearch'?'Upload drawings, BOMs and documents to extract items and search suppliers in batches.':page==='quotations'?'Compare supplier quotations, public listings and previous purchase prices.':page==='admin'?'Approve employee registrations and manage company workspace access.':'Search public supplier webpages and compare results with your saved purchase history.'}</p></div><div className="heading-actions">{page!=='purchases'&&page!=='websearch'&&page!=='admin'&&<button className="secondary" onClick={()=>setShowSupplier(true)}><Plus size={16}/> Add supplier</button>}{page!=='suppliers'&&page!=='admin'&&<button className="primary" onClick={()=>setShowPurchase(true)}><Plus size={16}/> Add purchase</button>}</div></div>
        {error&&<div className="error-banner">{error}</div>}
        {page==='admin'&&<section className="panel"><div className="panel-head"><div><h2>Company workspace users</h2><p className="muted">Only approved users can access shared procurement records. Revoke access before deleting a member's approval history.</p></div><button className="secondary" onClick={loadWorkspaceUsers}><RefreshCw size={15}/> Refresh</button></div>{usersLoading?<p className="muted">Loading user requests…</p>:<div className="table-wrap"><table><thead><tr><th>EMAIL</th><th>ROLE</th><th>STATUS</th><th>REQUESTED</th><th>ACTION</th></tr></thead><tbody>{workspaceUsers.map(u=><tr key={u.id}><td><strong>{u.email}</strong></td><td>{u.role}</td><td><span className="type-pill">{u.status}</span></td><td>{dateLabel(u.requested_at)}</td><td>{u.role!=='admin'&&u.status!=='approved'&&<button className="text-btn" onClick={()=>reviewWorkspaceUser(u,'approved')}><UserCheck size={14}/> Approve</button>}{u.role!=='admin'&&u.status==='approved'&&<button className="text-btn danger-text" onClick={()=>reviewWorkspaceUser(u,'revoked')}>Revoke</button>}{u.role!=='admin'&&u.status!=='rejected'&&u.status!=='revoked'&&<button className="text-btn danger-text" onClick={()=>reviewWorkspaceUser(u,'rejected')}>Reject</button>}{u.role!=='admin'&&u.status!=='approved'&&<button className="text-btn danger-text" title="Delete approval history" onClick={()=>deleteWorkspaceApprovalHistory(u)}><Trash2 size={14}/> Delete history</button>}</td></tr>)}</tbody></table>{!workspaceUsers.length&&<Empty title="No registrations" text="New employee registrations will appear here for approval."/>}</div>}</section>}
        {page==='advancesearch'&&<AdvanceSearch session={session} suppliers={suppliers} purchases={purchases}/>}{page==='quotations'&&<QuotationAnalyser session={session} suppliers={suppliers} purchases={purchases}/>}
        {page==='overview'&&<><section className="panel storage-usage-panel"><div className="panel-head"><div><h2><HardDrive size={17}/> Supabase storage</h2><p className="muted">Company invoice and attachment storage · Free plan allowance</p></div><button className="text-btn" onClick={loadStorageUsage}><RefreshCw size={14}/> Refresh</button></div>{storageLoading?<p className="muted">Checking storage usage…</p>:storageError?<div className="error-banner">{storageError}</div>:storageUsage&&(()=>{const used=Number(storageUsage.used_bytes||0),quota=Number(storageUsage.quota_bytes||1073741824),left=Math.max(0,quota-used),pct=Math.min(100,used/quota*100),fmt=n=>n>=1073741824?(n/1073741824).toFixed(2)+' GB':n>=1048576?(n/1048576).toFixed(2)+' MB':n>=1024?(n/1024).toFixed(2)+' KB':n+' bytes';return <><div className="storage-usage-values"><div><strong>{fmt(used)}</strong><span>Used</span></div><div><strong>{fmt(left)}</strong><span>Available</span></div><div><strong>{fmt(quota)}</strong><span>Total quota</span></div></div><div className="storage-meter"><span style={{width:pct+'%'}}/></div><div className="storage-foot"><span>{pct.toFixed(3)}% used</span><span>{Number(storageUsage.file_count||0)} stored file(s)</span></div></>})()}</section><div className="stats-grid"><Stat icon={Building2} label="Suppliers" value={suppliers.length}/><Stat icon={ClipboardList} label="Purchase entries" value={purchases.length}/><Stat icon={IndianRupee} label="Recorded spend" value={money(spend)}/><Stat icon={Clock3} label="Latest purchase" value={latest?dateLabel(latest.purchase_date):'—'}/></div><div className="two-col"><section className="panel"><div className="panel-head"><div><h2>Recent purchases</h2><p className="muted">Latest entries from your register</p></div><button className="text-btn" onClick={()=>setPage('purchases')}>View all</button></div><PurchaseTable rows={purchases.slice(0,6)}/></section><section className="panel"><div className="panel-head"><div><h2>Supplier network</h2><p className="muted">Your saved supplier directory</p></div><button className="text-btn" onClick={()=>setPage('suppliers')}>View all</button></div>{suppliers.slice(0,6).map(s=><div className="supplier-mini" key={s.id}><div className="avatar">{s.supplier_name?.slice(0,1)?.toUpperCase()}</div><div><strong>{s.supplier_name}</strong><span>{s.supplier_type||'Supplier'} · {s.city||'—'}</span></div></div>)}{!suppliers.length&&<Empty title="No suppliers yet" text="Add your first supplier to build your directory."/>}</section></div></>}
        {page==='suppliers'&&<><div className="toolbar"><div className="searchbox"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search supplier, type, city or notes…"/></div><select className="filter-select" value={supplierTypeFilter} onChange={e=>setSupplierTypeFilter(e.target.value)}><option>All types</option>{['Manufacturer','Distributor','Dealer','Trader','Fabricator','Job work','Service provider','Other'].map(x=><option key={x}>{x}</option>)}</select><span className="result-count">{filteredSuppliers.length} suppliers</span></div><section className="panel"><div className="table-wrap"><table><thead><tr><th>SUPPLIER</th><th>TYPE</th><th>LOCATION</th><th>CONTACT</th><th>EMAIL / WEBSITE</th><th>ACTIONS</th></tr></thead><tbody>{filteredSuppliers.map(s=><tr key={s.id}><td><strong>{s.supplier_name}</strong><small>{s.contact_person||'—'}</small></td><td><span className="type-pill">{s.supplier_type||'Other'}</span></td><td>{s.city||'—'}<small>{s.address||''}</small></td><td>{s.phone||'—'}</td><td>{s.email||s.website||'—'}</td><td><button className="text-btn" onClick={()=>openSupplierEdit(s)}>Edit</button> <button className="text-btn" onClick={()=>openHistory('suppliers',s)}>History</button> {workspaceMembership.role==='admin'&&<button className="text-btn danger-text" onClick={()=>deleteSupplier(s)}><Trash2 size={14}/> Delete</button>}</td></tr>)}</tbody></table>{!filteredSuppliers.length&&<Empty title="No matching suppliers" text="Add a supplier or change your search."/>}</div></section></>}
        {page==='websearch'&&<><form className="web-search-form" onSubmit={searchSuppliers}><div className="searchbox web-searchbox"><Search size={18}/><input value={webQuery} onChange={e=>setWebQuery(e.target.value)} placeholder="e.g. SS304 pipe 8 mm OD manufacturer Coimbatore"/><button className="primary" disabled={webLoading||!webQuery.trim()}>{webLoading?'Searching…':'Search web'}</button></div><p className="muted">Searches public supplier webpages and separately checks your saved supplier and purchase registers. Stock and current prices are not assumed.</p></form>{webError&&<div className="error-banner">{webError}</div>}{webLoading&&<section className="panel"><div className="loading-search"><RefreshCw size={20}/> Searching supplier webpages…</div></section>}{!webLoading&&webSearched&&!webResults.length&&!webError&&<section className="panel"><Empty title="No results returned" text="Try a broader product name, material or size."/></section>}<div className="search-results-grid"><section className="panel result-table-panel"><div className="panel-head"><div><h2>Web-discovered suppliers</h2><p className="muted">Public supplier webpages matching your search · Coimbatore prioritised</p></div><span className="result-count">{webResults.length} results</span></div><div className="table-wrap"><table><thead><tr><th>WEBPAGE / COMPANY</th><th>DETAILS FOUND</th><th>SOURCE</th></tr></thead><tbody>{webResults.map((r,i)=><tr key={r.url||i}><td><strong>{r.title||'Supplier webpage'}</strong><small>{r.domain||'Web result'}</small></td><td>{r.content||'Open source page for details'}</td><td><a href={r.url} target="_blank" rel="noreferrer">Open webpage ↗</a></td></tr>)}</tbody></table>{webSearched&&!webResults.length&&!webLoading&&<Empty title="No web results" text="Try a broader item name or specification."/>}</div></section><section className="panel result-table-panel"><div className="panel-head"><div><h2>Your familiar suppliers</h2><p className="muted">Matched against your Supplier Register and Purchase Register</p></div><span className="result-count">{familiarSuppliers.length} saved</span></div><div className="table-wrap"><table><thead><tr><th>SUPPLIER</th><th>LOCATION / TYPE</th><th>MATCHED PURCHASE</th><th>LAST RATE</th><th>DATE</th></tr></thead><tbody>{familiarSuppliers.map(s=><tr key={s.id}><td><strong>{s.supplier_name}</strong><small>{s.phone||s.email||'Contact not recorded'}</small></td><td>{s.city||'—'}<small>{s.supplier_type||'Supplier'}</small></td><td>{s.latestPurchase?.item_description||'Supplier register match'}<small>{s.latestPurchase?.specification||s.matchedBy}</small></td><td>{s.latestPurchase?money(s.latestPurchase.unit_rate)+' / '+(s.latestPurchase.unit||'unit'):'—'}</td><td>{s.latestPurchase?dateLabel(s.latestPurchase.purchase_date):'—'}</td></tr>)}</tbody></table>{webSearched&&!familiarSuppliers.length&&<Empty title="No familiar supplier match" text="No saved supplier or purchase record matched this item yet."/>}</div></section></div>{!webSearched&&!webLoading&&<section className="panel"><Empty title="Search for an industrial item" text="Enter a product, grade, size or process to find supplier webpages and compare your previous purchases."/></section>}<p className="search-disclaimer">Search coverage depends on public search indexing. Confirm supplier identity, specification, stock, price and suitability directly with the supplier before purchase.</p></>}
        {page==='purchases'&&<><InvoiceImport suppliers={suppliers} onImported={loadData}/><div className="toolbar filter-toolbar"><div className="searchbox"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search item, specification, supplier, PO or invoice…"/></div><input className="filter-select" type="month" value={purchaseMonth} onChange={e=>setPurchaseMonth(e.target.value)}/><select className="filter-select" value={purchaseSupplier} onChange={e=>setPurchaseSupplier(e.target.value)}><option value="All suppliers">All suppliers</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.supplier_name}</option>)}</select><label>From <input type="date" value={purchaseFrom} onChange={e=>setPurchaseFrom(e.target.value)}/></label><label>To <input type="date" value={purchaseTo} onChange={e=>setPurchaseTo(e.target.value)}/></label><button className="text-btn" onClick={()=>{setQuery('');setPurchaseMonth('');setPurchaseSupplier('All suppliers');setPurchaseFrom('');setPurchaseTo('')}}>Clear filters</button><span className="result-count">{filteredPurchases.length} entries</span></div><section className="panel"><PurchaseTable rows={filteredPurchases} detailed onEdit={openPurchaseEdit} onHistory={p=>openHistory('purchases',p)} onDelete={deletePurchase} allowDelete={workspaceMembership.role==='admin'}/></section></>}
        <footer className="footer-note">Supplier Data Agent · Private procurement workspace · Prices shown in INR</footer>
      </div>
    </main>
    {showSupplier&&<Modal title={editingSupplier?'Edit supplier':'Add supplier'} onClose={()=>{setShowSupplier(false);setEditingSupplier(null)}}><form className="form-grid" onSubmit={addSupplier}><Field label="Supplier name *"><input required value={supplierForm.supplier_name} onChange={e=>setSupplierForm({...supplierForm,supplier_name:e.target.value})}/></Field><Field label="Supplier type"><select value={supplierForm.supplier_type} onChange={e=>setSupplierForm({...supplierForm,supplier_type:e.target.value})}>{['Manufacturer','Distributor','Dealer','Trader','Fabricator','Job work','Service provider','Other'].map(x=><option>{x}</option>)}</select></Field><Field label="Contact person"><input value={supplierForm.contact_person} onChange={e=>setSupplierForm({...supplierForm,contact_person:e.target.value})}/></Field><Field label="Phone"><input value={supplierForm.phone} onChange={e=>setSupplierForm({...supplierForm,phone:e.target.value})}/></Field><Field label="Email"><input type="email" value={supplierForm.email} onChange={e=>setSupplierForm({...supplierForm,email:e.target.value})}/></Field><Field label="Website"><input value={supplierForm.website} onChange={e=>setSupplierForm({...supplierForm,website:e.target.value})}/></Field><Field label="Address"><input value={supplierForm.address} onChange={e=>setSupplierForm({...supplierForm,address:e.target.value})}/></Field><Field label="City"><input value={supplierForm.city} onChange={e=>setSupplierForm({...supplierForm,city:e.target.value})}/></Field><Field label="State"><input value={supplierForm.state} onChange={e=>setSupplierForm({...supplierForm,state:e.target.value})}/></Field><Field label="PIN code"><input value={supplierForm.pincode} onChange={e=>setSupplierForm({...supplierForm,pincode:e.target.value})}/></Field><Field label="Notes" wide><textarea value={supplierForm.notes} onChange={e=>setSupplierForm({...supplierForm,notes:e.target.value})}/></Field><div className="form-actions"><button type="button" className="secondary" onClick={()=>setShowSupplier(false)}>Cancel</button><button className="primary">{editingSupplier?'Save changes':'Save supplier'}</button></div></form></Modal>}
    {historyRecord&&<Modal title={historyRecord.tableName==='suppliers'?'Supplier edit history':'Purchase edit history'} onClose={()=>setHistoryRecord(null)}><div className="history-list">{historyLoading?<p>Loading history…</p>:historyRows.length?historyRows.map(h=>{const oldD=h.old_data||{},newD=h.new_data||{};const changed=Object.keys(newD).filter(k=>!['id','owner_id','created_at'].includes(k)&&JSON.stringify(oldD[k])!==JSON.stringify(newD[k]));return <article className="history-entry" key={h.id}><div className="history-meta"><strong>{new Date(h.changed_at).toLocaleString('en-IN')}</strong><span>Edited by: <b>{h.changed_by_email||'User identity not available for this older change'}</b></span></div>{changed.map(k=><p key={k}><b>{k.replaceAll('_',' ')}:</b> {oldD[k]==null?'—':String(oldD[k])} → {newD[k]==null?'—':String(newD[k])}</p>)}</article>}):<p>No edits recorded yet. Existing data is not backfilled.</p>}</div></Modal>}
    {showPurchase&&<Modal title={editingPurchase?'Edit purchase':'Record purchase'} onClose={()=>{setShowPurchase(false);setEditingPurchase(null)}}><form className="form-grid" onSubmit={addPurchase}><Field label="Item / description *" wide><input required value={purchaseForm.item_description} onChange={e=>setPurchaseForm({...purchaseForm,item_description:e.target.value})} placeholder="e.g. SS304 pipe 8 mm OD"/></Field><Field label="Specification"><input value={purchaseForm.specification} onChange={e=>setPurchaseForm({...purchaseForm,specification:e.target.value})} placeholder="Grade, size, drawing no."/></Field><Field label="Supplier name"><input list="supplier-options" value={purchaseForm.supplier_name} onChange={e=>{const name=e.target.value;const match=suppliers.find(s=>s.supplier_name.trim().toLowerCase()===name.trim().toLowerCase());setPurchaseForm({...purchaseForm,supplier_name:name,supplier_id:match?.id||''});}} placeholder="Type or select a saved supplier"/><datalist id="supplier-options">{suppliers.map(s=><option key={s.id} value={s.supplier_name}/>)}</datalist><small className="muted">Choose an existing name or type a new one. New names are added to your supplier directory when saved.</small></Field><Field label="Purchase date"><input type="date" required value={purchaseForm.purchase_date} onChange={e=>setPurchaseForm({...purchaseForm,purchase_date:e.target.value})}/></Field><Field label="Quantity"><input type="number" min="0.001" step="0.001" required value={purchaseForm.quantity} onChange={e=>setPurchaseForm({...purchaseForm,quantity:e.target.value})}/></Field><Field label="Unit"><select value={purchaseForm.unit} onChange={e=>setPurchaseForm({...purchaseForm,unit:e.target.value})}>{['Nos','Kg','Metre','Set','Litre','Box','Roll','Job','Other'].map(x=><option>{x}</option>)}</select></Field><Field label="Unit rate (₹)"><input type="number" min="0" step="0.01" required value={purchaseForm.unit_rate} onChange={e=>setPurchaseForm({...purchaseForm,unit_rate:e.target.value})}/></Field><Field label="GST (%)"><input type="number" min="0" max="100" step="0.01" value={purchaseForm.gst_percent} onChange={e=>setPurchaseForm({...purchaseForm,gst_percent:e.target.value})}/></Field><Field label="PO number"><input value={purchaseForm.po_number} onChange={e=>setPurchaseForm({...purchaseForm,po_number:e.target.value})}/></Field><Field label="Invoice number"><input value={purchaseForm.invoice_number} onChange={e=>setPurchaseForm({...purchaseForm,invoice_number:e.target.value})}/></Field><Field label="Lead time (days)"><input type="number" min="0" value={purchaseForm.lead_time_days} onChange={e=>setPurchaseForm({...purchaseForm,lead_time_days:e.target.value})}/></Field><Field label="Remarks" wide><textarea value={purchaseForm.remarks} onChange={e=>setPurchaseForm({...purchaseForm,remarks:e.target.value})}/></Field><div className="form-actions"><button type="button" className="secondary" onClick={()=>setShowPurchase(false)}>Cancel</button><button className="primary">{editingPurchase?'Save changes':'Save purchase'}</button></div></form></Modal>}
  </div>;
}

function Stat({icon:Icon,label,value}){return <div className="stat-card"><div className="stat-icon"><Icon size={18}/></div><span>{label}</span><strong>{value}</strong></div>}
function Empty({title,text}){return <div className="empty"><PackageSearch size={25}/><strong>{title}</strong><span>{text}</span></div>}
function PurchaseTable({rows,detailed=false,onEdit,onHistory,onDelete,allowDelete=false}){return <div className="table-wrap"><table><thead><tr><th>DATE</th><th>ITEM / SPECIFICATION</th><th>SUPPLIER</th><th>QTY</th><th>UNIT RATE</th><th>TOTAL</th>{detailed&&<><th>REFERENCE</th><th>ACTIONS</th></>}</tr></thead><tbody>{rows.map(p=><tr key={p.id}><td>{dateLabel(p.purchase_date)}</td><td><strong>{p.item_description||'—'}</strong><small>{p.specification||''}</small></td><td>{p.suppliers?.supplier_name||'—'}</td><td>{p.quantity} {p.unit||''}</td><td>{money(p.unit_rate)}</td><td><strong>{money(p.total_amount)}</strong></td>{detailed&&<><td>{p.po_number||p.invoice_number||'—'}</td><td><button className="text-btn" onClick={()=>onEdit?.(p)}>Edit</button> <button className="text-btn" onClick={()=>onHistory?.(p)}>History</button> {allowDelete&&<button className="text-btn danger-text" onClick={()=>onDelete?.(p)}><Trash2 size={14}/> Delete</button>}</td></>}</tr>)}</tbody></table>{!rows.length&&<Empty title="No purchase records" text="Record your first purchase to start building price history."/>}</div>}
function Modal({title,onClose,children}){return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&onClose()}><section className="modal"><div className="modal-head"><h2>{title}</h2><button className="icon-btn" onClick={onClose}><X/></button></div>{children}</section></div>}
function Field({label,wide,children}){return <label className={wide?'field wide':'field'}>{label}{children}</label>}

export default App;