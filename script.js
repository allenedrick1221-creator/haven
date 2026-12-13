// Standalone native DOM rendering and state management; no external JS libraries.
const root=document.getElementById('root'), fragment=Symbol('fragment');
let frames=new Map(), active=null, pending=false, route='login', user='', currentUser=null, rbacNotice='', authBooting=true;

const SAMPLE_PROPERTIES_SEED=[
  {title:"The Meridian Penthouse",address:"88 Skyline Blvd, Unit PH4, Bonifacio Global City, Taguig",price:"₱272,600,000",price_raw:272600000,beds:4,baths:4,sqft:3800,type:"Penthouse",status:"Available",img:"https://images.unsplash.com/photo-1628744876497-eb30460be9f6?w=800&h=550&fit=crop&auto=format",agent_name:"Victoria Ashworth",description:"A breathtaking full-floor penthouse crowning BGC's most coveted address. Featuring 12-ft ceilings, wraparound terraces with panoramic city views, and a chef's kitchen finished in Calacatta marble. Smart-home integration throughout.",amenities:["Rooftop Pool","Concierge 24/7","Private Elevator","Wine Cellar","Gym","Valet Parking"],year_built:2022,parking:2},
  {title:"Westbrook Garden Villa",address:"14 Elmwood Lane, Alabang, Muntinlupa",price:"₱179,840,000",price_raw:179840000,beds:5,baths:5,sqft:5200,type:"Villa",status:"Available",img:"https://images.unsplash.com/photo-1638885930125-85350348d266?w=800&h=550&fit=crop&auto=format",agent_name:"Marcus Reinholt",description:"Secluded estate on 1.4 acres of manicured grounds. Original Georgian architecture restored with contemporary interiors. Heated pool, pool house, and a wine cave. Walking distance to town center.",amenities:["Heated Pool","Pool House","Wine Cave","Home Theater","Guest Suite","3-Car Garage"],year_built:1998,parking:3},
  {title:"Harbor Loft 12B",address:"200 Pier Street, Unit 12B, Pasay City, Metro Manila",price:"₱81,480,000",price_raw:81480000,beds:2,baths:2,sqft:1680,type:"Apartment",status:"Reserved",img:"https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?w=800&h=550&fit=crop&auto=format",agent_name:"Nadia Osei",description:"Industrial-chic waterfront loft with exposed concrete ceilings, floor-to-ceiling windows, and direct bay views. Open-plan living with a custom kitchen island and heated concrete floors.",amenities:["Waterfront Views","Rooftop Deck","Dog Run","Bike Storage","Doorman","Storage Unit"],year_built:2019,parking:1},
  {title:"Clarendon Row House",address:"52 Clarendon Street, San Antonio Village, Makati",price:"₱117,950,000",price_raw:117950000,beds:4,baths:3,sqft:3100,type:"Townhouse",status:"Available",img:"https://images.unsplash.com/photo-1503174971373-b1f69850bded?w=800&h=550&fit=crop&auto=format",agent_name:"James Calloway",description:"A pristine Makati townhouse spanning five floors. Reclaimed oak flooring, original crown moldings paired with a seamlessly modern kitchen. Private cobblestone courtyard and rooftop garden.",amenities:["Private Courtyard","Rooftop Garden","Fireplace","Chef's Kitchen","Smart Home","Basement"],year_built:1995,parking:1},
  {title:"Azure Sky 32A",address:"1 Marina Drive, Unit 32A, Mall of Asia Complex, Pasay",price:"₱314,580,000",price_raw:314580000,beds:3,baths:3,sqft:2900,type:"Penthouse",status:"Available",img:"https://images.unsplash.com/photo-1628745277862-bc0b2d68c50c?w=800&h=550&fit=crop&auto=format",agent_name:"Sofia Mendes",description:"Iconic Manila Bay penthouse with sunset and ocean views from every room. Italian porcelain flooring, Sub-Zero and Wolf appliances, and a private plunge pool on the wraparound terrace.",amenities:["Private Plunge Pool","Bay Views","Spa","Concierge","Private Beach Club","EV Charging"],year_built:2023,parking:2},
  {title:"The Langham Residence",address:"400 Ayala Avenue, Unit 18C, Makati City",price:"₱154,490,000",price_raw:154490000,beds:3,baths:2,sqft:2200,type:"Apartment",status:"Sold",img:"https://images.unsplash.com/photo-1578683010236-d716f9a3f461?w=800&h=550&fit=crop&auto=format",agent_name:"David Stirling",description:"White-glove pre-selling condominium on Ayala Avenue. Gracious room proportions, herringbone hardwood floors, and a formal dining room. Premium fit-out throughout. Pet-friendly building.",amenities:["Doorman","Live-in Caretaker","Central Laundry","Bike Storage","Rooftop","Cold Storage"],year_built:2020,parking:0}
];

function mapProperty(row){
  return {
    id:row.id,title:row.title,address:row.address,price:row.price,priceRaw:Number(row.price_raw),
    beds:row.beds,baths:row.baths,sqft:row.sqft,type:row.type,status:row.status,img:row.img,
    agent:row.agent_name,description:row.description,amenities:row.amenities||[],
    yearBuilt:row.year_built,parking:row.parking
  };
}
function reqClient(){
  const c=window.getHavenSupabaseClient&&window.getHavenSupabaseClient();
  if(!c)throw new Error('Supabase client is not initialized.');
  return c;
}
const HAVEN_API={
  async getProfileForUser(u){
    const c=reqClient();
    const {data,error}=await c.from('profiles').select('id,email,full_name,role').eq('id',u.id).single();
    if(error||!data){
      const fallbackName=u.user_metadata?.full_name||u.email?.split('@')[0]||'User';
      return {id:u.id,email:u.email||'',name:fallbackName,role:'customer'};
    }
    return {id:data.id,email:data.email,name:data.full_name,role:data.role==='agent'?'agent':'customer'};
  },
  async fetchProperties(){
    const c=reqClient();
    const {data,error}=await c.from('properties').select('*').order('id',{ascending:true});
    if(error)throw new Error(error.message);
    return (data||[]).map(mapProperty);
  },
  async seedProperties(){
    const c=reqClient();
    const {data,error}=await c.from('properties').insert(SAMPLE_PROPERTIES_SEED).select();
    if(error)throw new Error(error.message);
    return (data||[]).map(mapProperty);
  },
  async updatePropertyStatus(id,status){
    const c=reqClient();
    const {data,error}=await c.from('properties').update({status}).eq('id',id).select().single();
    if(error)throw new Error(error.message);
    return mapProperty(data);
  },
  async fetchInquiries(){
    const c=reqClient();
    const {data,error}=await c.from('inquiries').select('*').order('created_at',{ascending:false});
    if(error)throw new Error(error.message);
    return data||[];
  },
  async createInquiry(payload){
    const c=reqClient();
    const {data,error}=await c.from('inquiries').insert([payload]).select().single();
    if(error)throw new Error(error.message);
    return data;
  },
  async fetchReservations(){
    const c=reqClient();
    const {data,error}=await c.from('reservations').select('*').order('created_at',{ascending:false});
    if(error)throw new Error(error.message);
    return data||[];
  },
  async createReservation(payload){
    const c=reqClient();
    const {data,error}=await c.from('reservations').insert([payload]).select().single();
    if(error){
      if(error.code==='23505')throw new Error('This property already has an active reservation.');
      throw new Error(error.message);
    }
    return data;
  },
  async fetchRevenues(){
    const c=reqClient();
    const {data,error}=await c.from('revenues').select('*').order('created_at',{ascending:false});
    if(error)throw new Error(error.message);
    return data||[];
  },
  async createRevenue(payload){
    const c=reqClient();
    const {data,error}=await c.from('revenues').insert([{...payload,verified:false}]).select().single();
    if(error)throw new Error(error.message);
    return data;
  },
  async verifyRevenue(id){
    const c=reqClient();
    const {data,error}=await c.from('revenues').update({verified:true}).eq('id',id).select().single();
    if(error)throw new Error(error.message);
    return data;
  }
};
function isValidEmail(e){return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e||'').trim())}

function useState(initial){const f=active,i=f.index++;if(!(i in f.values))f.values[i]=typeof initial==='function'?initial():initial;return [f.values[i],v=>{f.values[i]=typeof v==='function'?v(f.values[i]):v;schedule()}]}
function useEffect(fn,deps){const f=active,i=f.index++;if(!(i in f.values)){f.values[i]=true;f.cleanups.push(fn())}}
function schedule(){if(!pending){pending=true;queueMicrotask(()=>{pending=false;render()})}}
function element(type,props,...children){return {type,props:props||{},children:children.flat(Infinity)}}
function build(v,path,svg=false){if(v==null||typeof v==='boolean')return document.createTextNode('');if(typeof v!=='object')return document.createTextNode(String(v));if(v.type===fragment){const n=document.createDocumentFragment();v.children.forEach((c,i)=>n.append(build(c,path+'.'+i,svg)));return n}if(typeof v.type==='function'){const key=path+':'+v.type.name;let f=frames.get(key);if(!f){f={values:[],cleanups:[]};frames.set(key,f)}f.index=0;f.seen=true;const prev=active;active=f;const result=v.type({...v.props,children:v.children.length===1?v.children[0]:v.children});active=prev;return build(result,path+'.c',svg)}svg=svg||v.type==='svg';const n=svg?document.createElementNS('http://www.w3.org/2000/svg',v.type):document.createElement(v.type);n.dataset.domPath=path;for(const [k,val] of Object.entries(v.props)){if(val==null||k==='key'||k==='value'||k==='checked')continue;if(k==='style'){Object.assign(n.style,Object.fromEntries(Object.entries(val).map(([a,b])=>[a,typeof b==='number'&&!['opacity','fontWeight','zIndex','flex','lineHeight','order'].includes(a)&&b!==0?b+'px':b])));continue}if(k.startsWith('on')&&typeof val==='function'){let ev=k.slice(2).toLowerCase();if(ev==='change'&&['input','textarea'].includes(v.type)&&!['checkbox','radio','file'].includes(v.props.type))ev='input';n.addEventListener(ev,val);continue}const attr=({className:'class',htmlFor:'for',strokeWidth:'stroke-width',strokeLinecap:'stroke-linecap',strokeLinejoin:'stroke-linejoin',fillRule:'fill-rule',clipRule:'clip-rule'})[k]||k;if(typeof val==='boolean'){if(val)n.setAttribute(attr,'')}else n.setAttribute(attr,String(val))}v.children.forEach((c,i)=>n.append(build(c,path+'.'+(c?.props?.key??i),svg)));if('value'in v.props)n.value=v.props.value;if('checked'in v.props)n.checked=v.props.checked;return n}
function navigate(r){
  if(r==='login'){
    currentUser=null;user='';
    const client=window.getHavenSupabaseClient&&window.getHavenSupabaseClient();
    if(client&&client.auth)client.auth.signOut().catch(()=>{});
  }else if(!currentUser){
    r='login';
  }else if((r==='catalog'||r==='erd')&&currentUser.role!=='agent'){
    rbacNotice='Agent access required for Agent Catalog and ERD.';
    r='flow';
  }else{
    rbacNotice='';
  }
  route=r;
  for(const f of frames.values())f.cleanups.forEach(c=>typeof c==='function'&&c());
  frames.clear();render();window.scrollTo(0,0);
}
function render(){
  if(authBooting){
    root.replaceChildren(build(element('div',{className:'min-h-screen flex items-center justify-center',style:{background:'#0a0a0a',color:'#c9a96e'}},'Connecting to HAVEN…'),'boot'));
    document.getElementById('tools').hidden=true;
    return;
  }
  const old=document.activeElement, path=old?.dataset?.domPath;let start,end;try{start=old.selectionStart;end=old.selectionEnd}catch{};
  for(const f of frames.values())f.seen=false;
  const logout=()=>navigate('login');
  const handleAuth=(authUser)=>{currentUser=authUser;user=authUser.name;rbacNotice='';navigate(authUser.role==='agent'?'catalog':'flow')};
  const view=route==='login'?element(LoginPage,{onLogin:handleAuth}):route==='erd'?element(ERDPage,{onBack:()=>navigate('catalog')}):route==='catalog'?element(CatalogPage,{agentName:user,userRole:currentUser?.role||'agent',onLogout:logout}):element(CustomerFlow,{agentName:user,userRole:currentUser?.role||'customer',rbacNotice,onDismissNotice:()=>{rbacNotice='';render()},onLogout:logout});
  root.replaceChildren(build(view,'root'));
  for(const [k,f] of frames)if(!f.seen){f.cleanups.forEach(c=>typeof c==='function'&&c());frames.delete(k)}
  if(path){const next=[...root.querySelectorAll('[data-dom-path]')].find(n=>n.dataset.domPath===path);if(next){next.focus({preventScroll:true});try{next.setSelectionRange(start,end)}catch{}}}
  const tools=document.getElementById('tools');
  tools.hidden=route==='login'||!currentUser;
  const isAgent=currentUser?.role==='agent';
  tools.querySelectorAll('[data-route="catalog"],[data-route="erd"]').forEach(btn=>{btn.hidden=!isAgent;});
}

const LoginPage=(()=>{
// Catalog property images to cycle through on the left panel
const HERO_SLIDES = [
    {
        img: "https://images.unsplash.com/photo-1694057545160-e4b0deffe34a?w=1400&h=1000&fit=crop&auto=format",
        title: "Azure Sky 32A",
        location: "Mall of Asia Complex, Pasay",
        price: "₱314,580,000",
        type: "Penthouse",
    },
    {
        img: "https://images.unsplash.com/photo-1666585607888-3f6fe0b323d8?w=1400&h=1000&fit=crop&auto=format",
        title: "The Meridian Penthouse",
        location: "Bonifacio Global City, Taguig",
        price: "₱272,600,000",
        type: "Penthouse",
    },
    {
        img: "https://images.unsplash.com/photo-1747380755783-61befe9b3da7?w=1400&h=1000&fit=crop&auto=format",
        title: "Westbrook Garden Villa",
        location: "Alabang, Muntinlupa",
        price: "₱179,840,000",
        type: "Villa",
    },
    {
        img: "https://images.unsplash.com/photo-1680416124510-5eae1beca412?w=1400&h=1000&fit=crop&auto=format",
        title: "Clarendon Row House",
        location: "San Antonio Village, Makati",
        price: "₱117,950,000",
        type: "Townhouse",
    },
];
function ForgotPasswordModal({ onClose }) {
    const [email, setEmail] = useState("");
    const [err, setErr] = useState("");
    const [sent, setSent] = useState(false);
    const [loading, setLoading] = useState(false);
    async function handleReset(e) {
        e.preventDefault();
        setErr("");
        if (!isValidEmail(email)) { setErr("Please enter a valid email address."); return; }
        setLoading(true);
        try {
            const client = reqClient();
            const { error } = await client.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin });
            if (error) { setErr(error.message); setLoading(false); return; }
            setLoading(false);
            setSent(true);
        } catch (ex) {
            setLoading(false);
            setErr(ex.message || "Unable to send reset email.");
        }
    }
    return (element("div", { className: "fixed inset-0 z-50 flex items-center justify-center p-4", style: { background: "rgba(0,0,0,0.75)", backdropFilter: "blur(6px)" }, onClick: (e) => e.target === e.currentTarget && onClose() },
        element("div", { className: "w-full max-w-sm rounded-2xl overflow-hidden border", style: { background: "#111111", borderColor: "#2a2418" } },
            element("div", { className: "px-6 py-4 border-b flex items-center justify-between", style: { borderColor: "#2a2418" } },
                element("p", { className: "text-sm font-semibold", style: { color: "#f0e6c8" } }, "Reset Password"),
                element("button", { type: "button", onClick: onClose, "aria-label": "Close reset modal", style: { color: "#7a6e58" } }, "\u2715")),
            element("div", { className: "p-6" },
                sent ? (element("div", { className: "text-center py-4" },
                    element("p", { className: "text-sm font-semibold mb-1", style: { color: "#6fcf97" } }, "Reset Link Dispatched"),
                    element("p", { className: "text-xs mb-4", style: { color: "#7a6e58" } }, `If an account exists for ${email}, password reset instructions have been sent.`),
                    element("button", { type: "button", onClick: onClose, className: "w-full py-2.5 rounded text-sm font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, "Back to Sign In"))) : (element("form", { onSubmit: handleReset, className: "flex flex-col gap-3" },
                    element("p", { className: "text-xs", style: { color: "#7a6e58" } }, "Enter your registered email to receive a password reset link."),
                    element("input", { type: "email", placeholder: "you@haven.com.ph", value: email, onChange: (e) => setEmail(e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } }),
                    err && element("p", { className: "text-xs px-3 py-2 rounded", style: { color: "#f87171", background: "#1a0a0a", border: "1px solid #3a1515" } }, err),
                    element("button", { type: "submit", disabled: loading, className: "w-full py-2.5 rounded text-sm font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, loading ? "Sending\u2026" : "Send Reset Link")))))));
}
function RegisterModal({ onSuccess, onClose }) {
    const [fullName, setFullName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [err, setErr] = useState("");
    const [info, setInfo] = useState("");
    const [loading, setLoading] = useState(false);
    async function handleRegister(e) {
        e.preventDefault();
        setErr("");
        setInfo("");
        if (!fullName.trim()) { setErr("Please enter your full name."); return; }
        if (!isValidEmail(email)) { setErr("Please enter a valid email address."); return; }
        if (password.length < 6) { setErr("Password must be at least 6 characters."); return; }
        setLoading(true);
        const cleanEmail = email.trim();
        const cleanName = fullName.trim();
        try {
            const client = reqClient();
            const { data, error } = await client.auth.signUp({ email: cleanEmail, password, options: { data: { full_name: cleanName } } });
            if (error) { setErr(error.message); setLoading(false); return; }
            if (data?.session && data?.user) {
                const profile = await HAVEN_API.getProfileForUser(data.user);
                setLoading(false);
                onSuccess(profile);
                return;
            }
            setLoading(false);
            setInfo("Account created! Please check your email to confirm your address before signing in.");
        } catch (ex) {
            setLoading(false);
            setErr(ex.message || "Registration failed.");
        }
    }
    return (element("div", { className: "fixed inset-0 z-50 flex items-center justify-center p-4", style: { background: "rgba(0,0,0,0.75)", backdropFilter: "blur(6px)" }, onClick: (e) => e.target === e.currentTarget && onClose() },
        element("div", { className: "w-full max-w-sm rounded-2xl overflow-hidden border", style: { background: "#111111", borderColor: "#2a2418" } },
            element("div", { className: "px-6 py-4 border-b flex items-center justify-between", style: { borderColor: "#2a2418" } },
                element("p", { className: "text-sm font-semibold", style: { color: "#f0e6c8" } }, "Create HAVEN Account"),
                element("button", { type: "button", onClick: onClose, "aria-label": "Close registration modal", style: { color: "#7a6e58" } }, "\u2715")),
            info ? (element("div", { className: "p-6 text-center" },
                element("p", { className: "text-sm font-semibold mb-2", style: { color: "#6fcf97" } }, "Confirm Your Email"),
                element("p", { className: "text-xs mb-4", style: { color: "#7a6e58" } }, info),
                element("button", { type: "button", onClick: onClose, className: "w-full py-2.5 rounded text-sm font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, "Back to Sign In"))) : (element("form", { onSubmit: handleRegister, className: "p-6 flex flex-col gap-3" },
                element("div", null,
                    element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Full Name"),
                    element("input", { type: "text", placeholder: "Maria Santos", value: fullName, onChange: (e) => setFullName(e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } })),
                element("div", null,
                    element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Email Address"),
                    element("input", { type: "email", placeholder: "maria@haven.com.ph", value: email, onChange: (e) => setEmail(e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } })),
                element("div", null,
                    element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Password (min 6 characters)"),
                    element("input", { type: "password", placeholder: "\u2022\u2022\u2022\u2022\u2022\u2022", value: password, onChange: (e) => setPassword(e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } })),
                element("p", { className: "text-xs px-3 py-2 rounded", style: { color: "#a08050", background: "#1a1500", border: "1px solid #2a2418" } }, "New accounts are registered as Customer. Agent access is granted by an administrator in Supabase."),
                err && element("p", { className: "text-xs px-3 py-2 rounded", style: { color: "#f87171", background: "#1a0a0a", border: "1px solid #3a1515" } }, err),
                element("button", { type: "submit", disabled: loading, className: "w-full py-2.5 rounded text-sm font-semibold mt-1", style: { background: "#c9a96e", color: "#0a0a0a" } }, loading ? "Creating account\u2026" : "Register & Sign In"))))));
}
function LoginPage({ onLogin }) {
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPass, setShowPass] = useState(false);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const [slideIdx, setSlideIdx] = useState(0);
    const [showForgot, setShowForgot] = useState(false);
    const [showRegister, setShowRegister] = useState(false);
    // Auto-advance the background slideshow every 5 s
    useEffect(() => {
        const id = setInterval(() => setSlideIdx((i) => (i + 1) % HERO_SLIDES.length), 5000);
        return () => clearInterval(id);
    }, []);
    const slide = HERO_SLIDES[slideIdx];
    async function handleOAuth(provider) {
        setError("");
        try {
            const client = reqClient();
            const { error: oauthErr } = await client.auth.signInWithOAuth({ provider, options: { redirectTo: window.location.origin } });
            if (oauthErr) setError(oauthErr.message);
        } catch (ex) {
            setError(ex.message || `${provider} sign-in is not configured on this Supabase project.`);
        }
    }
    async function handleSubmit(e) {
        e.preventDefault();
        setError("");
        const cleanEmail = email.trim();
        if (!cleanEmail || !password) {
            setError("Please enter your email and password.");
            return;
        }
        if (!isValidEmail(cleanEmail)) {
            setError("Please enter a valid email address.");
            return;
        }
        if (password.length < 6) {
            setError("Password must be at least 6 characters.");
            return;
        }
        setLoading(true);
        try {
            const client = reqClient();
            const { data, error: authErr } = await client.auth.signInWithPassword({ email: cleanEmail, password });
            if (authErr || !data?.user) {
                setLoading(false);
                setError(authErr?.message || "Invalid email or password.");
                return;
            }
            const profile = await HAVEN_API.getProfileForUser(data.user);
            setLoading(false);
            onLogin(profile);
        } catch (ex) {
            setLoading(false);
            setError(ex.message || "Authentication failed.");
        }
    }
    return (element(fragment, null,
        showForgot && (element(ForgotPasswordModal, { onClose: () => setShowForgot(false) })),
        showRegister && (element(RegisterModal, { onSuccess: (authUser) => { setShowRegister(false); onLogin(authUser); }, onClose: () => setShowRegister(false) })),
        element("div", { className: "min-h-screen flex" },
            element("div", { className: "hidden lg:flex flex-col justify-between w-[52%] relative overflow-hidden", style: { background: "#0a0a0a" } },
                HERO_SLIDES.map((s, i) => (element("img", { key: s.img, src: s.img, alt: s.title, className: "absolute inset-0 w-full h-full object-cover transition-opacity duration-1000", style: { opacity: i === slideIdx ? 0.45 : 0 } }))),
                element("div", { className: "absolute inset-0", style: { background: "linear-gradient(to top, rgba(10,8,2,0.95) 0%, rgba(10,8,2,0.3) 60%, transparent 100%)" } }),
                element("div", { className: "absolute inset-0 pointer-events-none", style: { background: "radial-gradient(ellipse at 0% 0%, rgba(201,169,110,0.07) 0%, transparent 60%)" } }),
                element("div", { className: "relative z-10 p-10" },
                    element("div", { className: "flex items-center gap-2" },
                        element("div", { className: "w-7 h-7 rounded-sm flex items-center justify-center", style: { background: "#c9a96e" } },
                            element("svg", { width: "14", height: "14", viewBox: "0 0 14 14", fill: "none" },
                                element("path", { d: "M7 1L13 7L7 13L1 7L7 1Z", fill: "#0a0a0a" }))),
                        element("span", { style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e", letterSpacing: "0.12em", fontSize: 17, fontWeight: 600 } }, "HAVEN"))),
                element("div", { className: "relative z-10 p-10 pb-10" },
                    element("div", { className: "flex gap-1.5 mb-5" }, HERO_SLIDES.map((_, i) => (element("button", { key: i, onClick: () => setSlideIdx(i), className: "rounded-full transition-all duration-300", style: {
                            width: i === slideIdx ? 20 : 6,
                            height: 6,
                            background: i === slideIdx ? "#c9a96e" : "#3a3228",
                        } })))),
                    element("div", { className: "inline-flex items-center gap-1.5 px-2.5 py-1 rounded mb-3", style: { background: "rgba(201,169,110,0.15)", border: "1px solid rgba(201,169,110,0.3)" } },
                        element("span", { className: "w-1.5 h-1.5 rounded-full", style: { background: "#c9a96e" } }),
                        element("span", { className: "text-xs", style: { color: "#c9a96e" } },
                            "Featured Listing \u00B7 ",
                            slide.type)),
                    element("p", { style: { fontFamily: "'DM Serif Display', serif", color: "#f0e6c8", fontSize: 28, fontWeight: 300, lineHeight: 1.2 } }, slide.title),
                    element("p", { className: "text-sm mt-1 mb-2", style: { color: "#7a6e58" } }, slide.location),
                    element("p", { style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e", fontSize: 20, fontWeight: 400 } }, slide.price),
                    element("div", { className: "flex items-center gap-6 mt-8 pt-6 border-t", style: { borderColor: "#2a2418" } }, [{ val: "2,400+", label: "Active listings" }, { val: "₱236B+", label: "Properties sold" }, { val: "98%", label: "Satisfaction" }].map(({ val, label }, i, arr) => (element("div", { key: label, className: "flex items-center gap-6" },
                        element("div", null,
                            element("p", { className: "text-lg font-semibold", style: { color: "#c9a96e" } }, val),
                            element("p", { className: "text-xs", style: { color: "#5a5248" } }, label)),
                        i < arr.length - 1 && element("div", { className: "w-px h-8", style: { background: "#2a2418" } }))))))),
            element("div", { className: "flex-1 flex flex-col justify-center px-8 sm:px-14 lg:px-16 relative overflow-hidden", style: { background: "#0d0d0d" } },
                element("div", { className: "absolute inset-0 lg:hidden" },
                    element("img", { src: slide.img, alt: "", className: "w-full h-full object-cover transition-opacity duration-1000", style: { opacity: 0.12 } }),
                    element("div", { className: "absolute inset-0", style: { background: "linear-gradient(135deg, rgba(10,8,2,0.97) 40%, rgba(20,15,5,0.88) 100%)" } })),
                element("div", { className: "relative z-10 flex flex-col flex-1 justify-center" },
                    element("div", { className: "flex items-center gap-2 mb-12 lg:hidden" },
                        element("div", { className: "w-7 h-7 rounded-sm flex items-center justify-center", style: { background: "#c9a96e" } },
                            element("svg", { width: "14", height: "14", viewBox: "0 0 14 14", fill: "none" },
                                element("path", { d: "M7 1L13 7L7 13L1 7L7 1Z", fill: "#0a0a0a" }))),
                        element("span", { style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e", letterSpacing: "0.1em", fontSize: 16 } }, "HAVEN")),
                    element("div", { className: "max-w-sm w-full mx-auto lg:mx-0" },
                        element("p", { className: "text-xs font-medium tracking-widest uppercase mb-2", style: { color: "#c9a96e" } }, "Agent Portal"),
                        element("h1", { style: { fontFamily: "'DM Serif Display', serif", color: "#f0e6c8", fontSize: 28, fontWeight: 300 } }, "Welcome back"),
                        element("p", { className: "text-sm mb-9 mt-1", style: { color: "#7a6e58" } }, "Sign in to your agent dashboard"),
                        element("div", { className: "flex gap-3 mb-6" },
                            element("button", { type: "button", onClick: () => handleOAuth("google"), className: "flex-1 flex items-center justify-center gap-2 py-2.5 rounded text-sm font-medium border transition-all", style: { borderColor: "#2a2418", color: "#f0e6c8", background: "#111111" }, onMouseEnter: (e) => (e.currentTarget.style.borderColor = "#4285F4"), onMouseLeave: (e) => (e.currentTarget.style.borderColor = "#2a2418") },
                                element("svg", { width: "16", height: "16", viewBox: "0 0 24 24" },
                                    element("path", { d: "M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z", fill: "#4285F4" }),
                                    element("path", { d: "M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z", fill: "#34A853" }),
                                    element("path", { d: "M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z", fill: "#FBBC05" }),
                                    element("path", { d: "M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z", fill: "#EA4335" })),
                                "Google"),
                            element("button", { type: "button", onClick: () => handleOAuth("linkedin_oidc"), className: "flex-1 flex items-center justify-center gap-2 py-2.5 rounded text-sm font-medium border transition-all", style: { borderColor: "#2a2418", color: "#f0e6c8", background: "#111111" }, onMouseEnter: (e) => (e.currentTarget.style.borderColor = "#0A66C2"), onMouseLeave: (e) => (e.currentTarget.style.borderColor = "#2a2418") },
                                element("svg", { width: "16", height: "16", viewBox: "0 0 24 24", fill: "#0A66C2" },
                                    element("path", { d: "M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" })),
                                "LinkedIn")),
                        element("div", { className: "flex items-center gap-3 mb-6" },
                            element("div", { className: "flex-1 h-px", style: { background: "#2a2418" } }),
                            element("span", { className: "text-xs", style: { color: "#5a5248" } }, "or continue with email"),
                            element("div", { className: "flex-1 h-px", style: { background: "#2a2418" } })),
                        element("form", { onSubmit: handleSubmit, className: "flex flex-col gap-4" },
                            element("div", null,
                                element("label", { className: "block text-xs font-medium mb-1.5 tracking-wide", style: { color: "#f0e6c8" } }, "Email address"),
                                element("input", { type: "email", value: email, onChange: (e) => setEmail(e.target.value), placeholder: "agent@haven.com.ph", className: "w-full px-4 py-3 rounded text-sm outline-none transition-all border", style: { borderColor: "#2a2418", background: "#111111", color: "#f0e6c8" }, onFocus: (e) => (e.target.style.borderColor = "#c9a96e"), onBlur: (e) => (e.target.style.borderColor = "#2a2418") })),
                            element("div", null,
                                element("div", { className: "flex justify-between items-center mb-1.5" },
                                    element("label", { className: "text-xs font-medium tracking-wide", style: { color: "#f0e6c8" } }, "Password"),
                                    element("button", { type: "button", onClick: () => setShowForgot(true), className: "text-xs hover:underline", style: { color: "#c9a96e" } }, "Forgot password?")),
                                element("div", { className: "relative" },
                                    element("input", { type: showPass ? "text" : "password", value: password, onChange: (e) => setPassword(e.target.value), placeholder: "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022", className: "w-full px-4 py-3 rounded text-sm outline-none transition-all border pr-10", style: { borderColor: "#2a2418", background: "#111111", color: "#f0e6c8" }, onFocus: (e) => (e.target.style.borderColor = "#c9a96e"), onBlur: (e) => (e.target.style.borderColor = "#2a2418") }),
                                    element("button", { type: "button", onClick: () => setShowPass(!showPass), className: "absolute right-3 top-1/2 -translate-y-1/2", style: { color: "#7a6e58" } }, showPass ? (element("svg", { width: "16", height: "16", fill: "none", viewBox: "0 0 24 24", stroke: "currentColor", strokeWidth: "1.5" },
                                        element("path", { strokeLinecap: "round", strokeLinejoin: "round", d: "M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88" }))) : (element("svg", { width: "16", height: "16", fill: "none", viewBox: "0 0 24 24", stroke: "currentColor", strokeWidth: "1.5" },
                                        element("path", { strokeLinecap: "round", strokeLinejoin: "round", d: "M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" }),
                                        element("path", { strokeLinecap: "round", strokeLinejoin: "round", d: "M15 12a3 3 0 11-6 0 3 3 0 016 0z" })))))),
                            element("div", { className: "flex items-center gap-2" },
                                element("input", { id: "remember", type: "checkbox", className: "w-3.5 h-3.5", style: { accentColor: "#c9a96e" } }),
                                element("label", { htmlFor: "remember", className: "text-xs", style: { color: "#7a6e58" } }, "Keep me signed in")),
                            error && (element("p", { className: "text-xs px-3 py-2 rounded", style: { color: "#f87171", background: "#1a0a0a", border: "1px solid #3a1515" } }, error)),
                            element("button", { type: "submit", disabled: loading, className: "w-full py-3 rounded text-sm font-semibold tracking-wide transition-all mt-1", style: { background: loading ? "#a08050" : "#c9a96e", color: "#0a0a0a", opacity: loading ? 0.8 : 1 } }, loading ? "Signing in…" : "Sign in to portal")),
                        element("p", { className: "text-xs text-center mt-6", style: { color: "#5a5248" } },
                            "New agent or client?",
                            " ",
                            element("button", { type: "button", onClick: () => setShowRegister(true), className: "hover:underline", style: { color: "#c9a96e" } }, "Create an account / Request access"))),
                    element("p", { className: "text-xs text-center mt-auto pt-10", style: { color: "#3a3228" } }, "\u00A9 2026 Haven Real Estate Group \u00B7 Privacy \u00B7 Terms")),
                element("div", { className: "relative z-10 lg:hidden flex items-center justify-center gap-3 pb-6 pt-2" },
                    element("div", { className: "flex gap-1.5" }, HERO_SLIDES.map((_, i) => (element("button", { key: i, onClick: () => setSlideIdx(i), className: "rounded-full transition-all duration-300", style: { width: i === slideIdx ? 16 : 5, height: 5, background: i === slideIdx ? "#c9a96e" : "#2a2418" } })))),
                    element("span", { className: "text-xs", style: { color: "#5a5248" } }, slide.title))))));
}

return LoginPage;})();

const PropertyModal=(()=>{
function PropertyModal({ property: p, onClose, statusColor, statusBg, onStatusChange }) {
    const [tab, setTab] = useState("overview");
    const [inquiryForm, setInquiryForm] = useState({ name: "", email: "", phone: "", message: "" });
    const [reserveForm, setReserveForm] = useState({ name: "", email: "", phone: "", date: "", notes: "" });
    const [inquiryDone, setInquiryDone] = useState(false);
    const [reserveDone, setReserveDone] = useState(false);
    const [formError, setFormError] = useState("");
    const [submitting, setSubmitting] = useState(false);
    async function submitInquiry(e) {
        e.preventDefault();
        setFormError("");
        if (!inquiryForm.name.trim() || !isValidEmail(inquiryForm.email) || !inquiryForm.phone.trim() || !inquiryForm.message.trim()) {
            setFormError("Please fill in your name, a valid email, phone number, and message.");
            return;
        }
        setSubmitting(true);
        try {
            await HAVEN_API.createInquiry({
                property_id: p.id,
                property_title: p.title,
                agent_name: p.agent,
                name: inquiryForm.name.trim(),
                email: inquiryForm.email.trim(),
                phone: inquiryForm.phone.trim(),
                message: inquiryForm.message.trim()
            });
            setInquiryDone(true);
        } catch (err) {
            setFormError((err && err.message) || "Failed to send inquiry.");
        } finally {
            setSubmitting(false);
        }
    }
    async function submitReserve(e) {
        e.preventDefault();
        setFormError("");
        if (!reserveForm.name.trim() || !isValidEmail(reserveForm.email) || !reserveForm.phone.trim() || !reserveForm.date) {
            setFormError("Please enter client name, valid email, phone number, and preferred viewing date.");
            return;
        }
        setSubmitting(true);
        try {
            await HAVEN_API.createReservation({
                property_id: p.id,
                property_title: p.title,
                agent_name: p.agent,
                client_name: reserveForm.name.trim(),
                client_email: reserveForm.email.trim(),
                client_phone: reserveForm.phone.trim(),
                viewing_date: reserveForm.date,
                notes: reserveForm.notes.trim()
            });
            if (onStatusChange) await onStatusChange(p.id, "Reserved");
            setReserveDone(true);
        } catch (err) {
            setFormError((err && err.message) || "Failed to create reservation.");
        } finally {
            setSubmitting(false);
        }
    }
    return (element("div", { className: "fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6", style: { background: "rgba(0,0,0,0.8)", backdropFilter: "blur(6px)" }, onClick: (e) => e.target === e.currentTarget && onClose() },
        element("div", { className: "w-full sm:max-w-3xl max-h-[95vh] rounded-t-2xl sm:rounded-2xl overflow-hidden flex flex-col border", style: { background: "#111111", borderColor: "#2a2418" } },
            element("div", { className: "relative flex-shrink-0", style: { height: 220, background: "#1a1a1a" } },
                element("img", { src: p.img, alt: p.title, className: "w-full h-full object-cover opacity-70" }),
                element("div", { className: "absolute inset-0", style: { background: "linear-gradient(to top, rgba(10,8,2,0.85) 0%, transparent 60%)" } }),
                element("button", { onClick: onClose, className: "absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center transition-all", style: { background: "rgba(0,0,0,0.6)", color: "#c9a96e", border: "1px solid #2a2418" } },
                    element("svg", { width: "16", height: "16", fill: "none", viewBox: "0 0 24 24", stroke: "currentColor", strokeWidth: "2" },
                        element("path", { strokeLinecap: "round", strokeLinejoin: "round", d: "M6 18L18 6M6 6l12 12" }))),
                element("div", { className: "absolute bottom-4 left-5 right-16" },
                    element("div", { className: "flex items-center gap-2 mb-1" },
                        element("span", { className: "text-xs font-semibold px-2 py-0.5 rounded", style: { background: statusBg[p.status], color: statusColor[p.status] } }, p.status),
                        element("span", { className: "text-xs", style: { color: "#7a6e58" } }, p.type)),
                    element("h2", { className: "text-xl font-light", style: { fontFamily: "'DM Serif Display', serif", color: "#f0e6c8" } }, p.title),
                    element("p", { className: "text-xs mt-0.5", style: { color: "#7a6e58" } }, p.address))),
            element("div", { className: "flex border-b flex-shrink-0", style: { borderColor: "#2a2418" } }, ["overview", "inquire", "reserve"].map((t) => (element("button", { type: "button", key: t, onClick: () => { setFormError(""); setTab(t); }, className: "flex-1 py-3 text-sm font-medium capitalize transition-all border-b-2", style: {
                    borderBottomColor: tab === t ? "#c9a96e" : "transparent",
                    color: tab === t ? "#c9a96e" : "#7a6e58",
                    background: "transparent",
                } }, t.charAt(0).toUpperCase() + t.slice(1))))),
            element("div", { className: "overflow-y-auto flex-1 p-5" },
                tab === "overview" && (element("div", null,
                    element("div", { className: "flex items-center justify-between mb-5" },
                        element("div", null,
                            element("p", { className: "text-2xl font-light", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, p.price),
                            element("p", { className: "text-xs mt-0.5", style: { color: "#7a6e58" } },
                                "Listed by ",
                                p.agent)),
                        element("div", { className: "flex gap-4" }, [
                            { value: p.beds, label: "Beds" },
                            { value: p.baths, label: "Baths" },
                            { value: p.sqft.toLocaleString(), label: "Sq ft" },
                            { value: p.yearBuilt, label: "Built" },
                        ].map(({ value, label }) => (element("div", { key: label, className: "text-center" },
                            element("p", { className: "text-lg font-semibold", style: { color: "#f0e6c8" } }, value),
                            element("p", { className: "text-xs", style: { color: "#7a6e58" } }, label)))))),
                    element("div", { className: "h-px mb-5", style: { background: "#2a2418" } }),
                    element("p", { className: "text-sm leading-relaxed mb-5", style: { color: "#a09080" } }, p.description),
                    element("div", { className: "h-px mb-5", style: { background: "#2a2418" } }),
                    element("h4", { className: "text-xs font-semibold tracking-widest uppercase mb-3", style: { color: "#7a6e58" } }, "Amenities"),
                    element("div", { className: "grid grid-cols-2 gap-2 mb-5" }, p.amenities.map((a) => (element("div", { key: a, className: "flex items-center gap-2 text-sm", style: { color: "#a09080" } },
                        element("span", { className: "w-1.5 h-1.5 rounded-full flex-shrink-0", style: { background: "#c9a96e" } }),
                        a)))),
                    element("div", { className: "h-px mb-5", style: { background: "#2a2418" } }),
                    element("div", { className: "grid grid-cols-3 gap-3" }, [
                        { label: "Property Type", value: p.type },
                        { label: "Year Built", value: p.yearBuilt },
                        { label: "Parking Spaces", value: p.parking === 0 ? "None" : p.parking },
                    ].map(({ label, value }) => (element("div", { key: label, className: "rounded p-3", style: { background: "#1a1a1a", border: "1px solid #2a2418" } },
                        element("p", { className: "text-xs mb-1", style: { color: "#7a6e58" } }, label),
                        element("p", { className: "text-sm font-medium", style: { color: "#f0e6c8" } }, value))))),
                    element("div", { className: "flex gap-3 mt-6" },
                        element("button", { onClick: () => setTab("inquire"), className: "flex-1 py-3 rounded text-sm font-medium border transition-all", style: { borderColor: "#2a2418", color: "#c9a96e", background: "transparent" }, onMouseEnter: (e) => (e.currentTarget.style.borderColor = "#c9a96e"), onMouseLeave: (e) => (e.currentTarget.style.borderColor = "#2a2418") }, "Send Inquiry"),
                        p.status === "Available" && (element("button", { onClick: () => setTab("reserve"), className: "flex-1 py-3 rounded text-sm font-semibold transition-all", style: { background: "#c9a96e", color: "#0a0a0a" } }, "Reserve Property"))))),
                tab === "inquire" && (element("div", null, inquiryDone ? (element("div", { className: "flex flex-col items-center py-12 text-center" },
                    element("div", { className: "w-12 h-12 rounded-full flex items-center justify-center mb-4", style: { background: "#0d2a1a", border: "1px solid #1a4a2a" } },
                        element("svg", { width: "22", height: "22", fill: "none", viewBox: "0 0 24 24", stroke: "#6fcf97", strokeWidth: "2" },
                            element("path", { strokeLinecap: "round", strokeLinejoin: "round", d: "M4.5 12.75l6 6 9-13.5" }))),
                    element("h3", { className: "text-lg font-light mb-1", style: { fontFamily: "'DM Serif Display', serif", color: "#f0e6c8" } }, "Inquiry Sent"),
                    element("p", { className: "text-sm", style: { color: "#7a6e58" } }, "The listing agent will follow up within 24 hours."),
                    element("button", { onClick: () => { setInquiryDone(false); setInquiryForm({ name: "", email: "", phone: "", message: "" }); }, className: "mt-6 text-sm underline", style: { color: "#c9a96e" } }, "Send another inquiry"))) : (element("form", { onSubmit: submitInquiry, className: "flex flex-col gap-4" },
                    element("p", { className: "text-sm font-light", style: { color: "#7a6e58" } },
                        "Inquire about ",
                        element("strong", { style: { color: "#c9a96e" } }, p.title),
                        " \u2014 an agent will respond within 24 hours."),
                    [
                        { label: "Full Name", key: "name", type: "text", placeholder: "Maria Santos" },
                        { label: "Email Address", key: "email", type: "email", placeholder: "maria@company.com" },
                        { label: "Phone Number", key: "phone", type: "tel", placeholder: "+63 917 555 0140" },
                    ].map(({ label, key, type, placeholder }) => (element("div", { key: key },
                        element("label", { className: "block text-xs font-medium mb-1.5", style: { color: "#f0e6c8" } }, label),
                        element("input", { type: type, placeholder: placeholder, value: inquiryForm[key], onChange: (e) => setInquiryForm({ ...inquiryForm, [key]: e.target.value }), className: "w-full px-4 py-3 rounded text-sm border outline-none transition-all", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" }, onFocus: (e) => (e.target.style.borderColor = "#c9a96e"), onBlur: (e) => (e.target.style.borderColor = "#2a2418") })))),
                    element("div", null,
                        element("label", { className: "block text-xs font-medium mb-1.5", style: { color: "#f0e6c8" } }, "Message"),
                        element("textarea", { rows: 4, placeholder: "I'm interested in scheduling a viewing for this property. Could you please provide availability?", value: inquiryForm.message, onChange: (e) => setInquiryForm({ ...inquiryForm, message: e.target.value }), className: "w-full px-4 py-3 rounded text-sm border outline-none transition-all resize-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" }, onFocus: (e) => (e.target.style.borderColor = "#c9a96e"), onBlur: (e) => (e.target.style.borderColor = "#2a2418") })),
                    formError && element("p", { className: "text-xs px-3 py-2 rounded", style: { color: "#f87171", background: "#1a0a0a", border: "1px solid #3a1515" } }, formError),
                    element("button", { type: "submit", disabled: submitting, className: "w-full py-3 rounded text-sm font-semibold transition-all", style: { background: submitting ? "#a08050" : "#c9a96e", color: "#0a0a0a", opacity: submitting ? 0.8 : 1 } }, submitting ? "Sending…" : "Send Inquiry"))))),
                tab === "reserve" && (element("div", null, p.status !== "Available" ? (element("div", { className: "flex flex-col items-center py-12 text-center" },
                    element("div", { className: "w-12 h-12 rounded-full flex items-center justify-center mb-4", style: { background: statusBg[p.status], border: `1px solid ${statusColor[p.status]}30` } },
                        element("svg", { width: "22", height: "22", fill: "none", viewBox: "0 0 24 24", stroke: statusColor[p.status], strokeWidth: "2" },
                            element("path", { strokeLinecap: "round", strokeLinejoin: "round", d: "M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" }))),
                    element("h3", { className: "text-lg font-light mb-1", style: { fontFamily: "'DM Serif Display', serif", color: "#f0e6c8" } },
                        "Property ",
                        p.status),
                    element("p", { className: "text-sm", style: { color: "#7a6e58" } }, "This property is no longer available for reservation. Contact the listing agent for details."))) : reserveDone ? (element("div", { className: "flex flex-col items-center py-12 text-center" },
                    element("div", { className: "w-12 h-12 rounded-full flex items-center justify-center mb-4", style: { background: "#2a1f0a", border: "1px solid #c9a96e40" } },
                        element("svg", { width: "22", height: "22", fill: "none", viewBox: "0 0 24 24", stroke: "#c9a96e", strokeWidth: "2" },
                            element("path", { strokeLinecap: "round", strokeLinejoin: "round", d: "M4.5 12.75l6 6 9-13.5" }))),
                    element("h3", { className: "text-lg font-light mb-1", style: { fontFamily: "'DM Serif Display', serif", color: "#f0e6c8" } }, "Reservation Submitted"),
                    element("p", { className: "text-sm max-w-xs", style: { color: "#7a6e58" } },
                        "Your reservation for ",
                        element("strong", { style: { color: "#c9a96e" } }, p.title),
                        " has been received. Confirmation will be sent to your email."))) : (element("form", { onSubmit: submitReserve, className: "flex flex-col gap-4" },
                    element("div", { className: "flex items-start gap-3 p-3 rounded", style: { background: "#1a1500", border: "1px solid #2a2418" } },
                        element("svg", { width: "16", height: "16", fill: "none", viewBox: "0 0 24 24", stroke: "#c9a96e", strokeWidth: "2", className: "flex-shrink-0 mt-0.5" },
                            element("path", { strokeLinecap: "round", strokeLinejoin: "round", d: "M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" })),
                        element("p", { className: "text-xs leading-relaxed", style: { color: "#a08050" } }, "Submitting a reservation request holds the property for 48 hours while your broker processes the paperwork. A signed agreement is required to confirm.")),
                    [
                        { label: "Client Full Name", key: "name", type: "text", placeholder: "Juan dela Cruz" },
                        { label: "Client Email", key: "email", type: "email", placeholder: "jdelacruz@gmail.com" },
                        { label: "Client Phone", key: "phone", type: "tel", placeholder: "+63 917 555 0282" },
                    ].map(({ label, key, type, placeholder }) => (element("div", { key: key },
                        element("label", { className: "block text-xs font-medium mb-1.5", style: { color: "#f0e6c8" } }, label),
                        element("input", { type: type, placeholder: placeholder, value: reserveForm[key], onChange: (e) => setReserveForm({ ...reserveForm, [key]: e.target.value }), className: "w-full px-4 py-3 rounded text-sm border outline-none transition-all", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" }, onFocus: (e) => (e.target.style.borderColor = "#c9a96e"), onBlur: (e) => (e.target.style.borderColor = "#2a2418") })))),
                    element("div", null,
                        element("label", { className: "block text-xs font-medium mb-1.5", style: { color: "#f0e6c8" } }, "Preferred Viewing Date"),
                        element("input", { type: "date", value: reserveForm.date, onChange: (e) => setReserveForm({ ...reserveForm, date: e.target.value }), className: "w-full px-4 py-3 rounded text-sm border outline-none transition-all", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8", colorScheme: "dark" }, onFocus: (e) => (e.target.style.borderColor = "#c9a96e"), onBlur: (e) => (e.target.style.borderColor = "#2a2418") })),
                    element("div", null,
                        element("label", { className: "block text-xs font-medium mb-1.5", style: { color: "#f0e6c8" } }, "Additional Notes"),
                        element("textarea", { rows: 3, placeholder: "Client is pre-approved for \u20B1280M. Looking for a 60-day close\u2026", value: reserveForm.notes, onChange: (e) => setReserveForm({ ...reserveForm, notes: e.target.value }), className: "w-full px-4 py-3 rounded text-sm border outline-none transition-all resize-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" }, onFocus: (e) => (e.target.style.borderColor = "#c9a96e"), onBlur: (e) => (e.target.style.borderColor = "#2a2418") })),
                    formError && element("p", { className: "text-xs px-3 py-2 rounded", style: { color: "#f87171", background: "#1a0a0a", border: "1px solid #3a1515" } }, formError),
                    element("button", { type: "submit", disabled: submitting, className: "w-full py-3 rounded text-sm font-semibold transition-all", style: { background: submitting ? "#a08050" : "#c9a96e", color: "#0a0a0a", opacity: submitting ? 0.8 : 1 } }, submitting ? "Processing…" : "Submit Reservation Request")))))))));
}

return PropertyModal;})();

const CatalogPage=(()=>{
const PROPERTIES = [
    {
        id: 1,
        title: "The Meridian Penthouse",
        address: "88 Skyline Blvd, Unit PH4, Bonifacio Global City, Taguig",
        price: "₱272,600,000",
        priceRaw: 272600000,
        beds: 4,
        baths: 4,
        sqft: 3800,
        type: "Penthouse",
        status: "Available",
        img: "https://images.unsplash.com/photo-1628744876497-eb30460be9f6?w=800&h=550&fit=crop&auto=format",
        agent: "Victoria Ashworth",
        description: "A breathtaking full-floor penthouse crowning BGC's most coveted address. Featuring 12-ft ceilings, wraparound terraces with panoramic city views, and a chef's kitchen finished in Calacatta marble. Smart-home integration throughout.",
        amenities: ["Rooftop Pool", "Concierge 24/7", "Private Elevator", "Wine Cellar", "Gym", "Valet Parking"],
        yearBuilt: 2022,
        parking: 2,
    },
    {
        id: 2,
        title: "Westbrook Garden Villa",
        address: "14 Elmwood Lane, Alabang, Muntinlupa",
        price: "₱179,840,000",
        priceRaw: 179840000,
        beds: 5,
        baths: 5,
        sqft: 5200,
        type: "Villa",
        status: "Available",
        img: "https://images.unsplash.com/photo-1638885930125-85350348d266?w=800&h=550&fit=crop&auto=format",
        agent: "Marcus Reinholt",
        description: "Secluded estate on 1.4 acres of manicured grounds. Original Georgian architecture restored with contemporary interiors. Heated pool, pool house, and a wine cave. Walking distance to town center.",
        amenities: ["Heated Pool", "Pool House", "Wine Cave", "Home Theater", "Guest Suite", "3-Car Garage"],
        yearBuilt: 1998,
        parking: 3,
    },
    {
        id: 3,
        title: "Harbor Loft 12B",
        address: "200 Pier Street, Unit 12B, Pasay City, Metro Manila",
        price: "₱81,480,000",
        priceRaw: 81480000,
        beds: 2,
        baths: 2,
        sqft: 1680,
        type: "Apartment",
        status: "Reserved",
        img: "https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?w=800&h=550&fit=crop&auto=format",
        agent: "Nadia Osei",
        description: "Industrial-chic waterfront loft with exposed concrete ceilings, floor-to-ceiling windows, and direct bay views. Open-plan living with a custom kitchen island and heated concrete floors.",
        amenities: ["Waterfront Views", "Rooftop Deck", "Dog Run", "Bike Storage", "Doorman", "Storage Unit"],
        yearBuilt: 2019,
        parking: 1,
    },
    {
        id: 4,
        title: "Clarendon Row House",
        address: "52 Clarendon Street, San Antonio Village, Makati",
        price: "₱117,950,000",
        priceRaw: 117950000,
        beds: 4,
        baths: 3,
        sqft: 3100,
        type: "Townhouse",
        status: "Available",
        img: "https://images.unsplash.com/photo-1503174971373-b1f69850bded?w=800&h=550&fit=crop&auto=format",
        agent: "James Calloway",
        description: "A pristine Makati townhouse spanning five floors. Reclaimed oak flooring, original crown moldings paired with a seamlessly modern kitchen. Private cobblestone courtyard and rooftop garden.",
        amenities: ["Private Courtyard", "Rooftop Garden", "Fireplace", "Chef's Kitchen", "Smart Home", "Basement"],
        yearBuilt: 1995,
        parking: 1,
    },
    {
        id: 5,
        title: "Azure Sky 32A",
        address: "1 Marina Drive, Unit 32A, Mall of Asia Complex, Pasay",
        price: "₱314,580,000",
        priceRaw: 314580000,
        beds: 3,
        baths: 3,
        sqft: 2900,
        type: "Penthouse",
        status: "Available",
        img: "https://images.unsplash.com/photo-1628745277862-bc0b2d68c50c?w=800&h=550&fit=crop&auto=format",
        agent: "Sofia Mendes",
        description: "Iconic Manila Bay penthouse with sunset and ocean views from every room. Italian porcelain flooring, Sub-Zero and Wolf appliances, and a private plunge pool on the wraparound terrace.",
        amenities: ["Private Plunge Pool", "Bay Views", "Spa", "Concierge", "Private Beach Club", "EV Charging"],
        yearBuilt: 2023,
        parking: 2,
    },
    {
        id: 6,
        title: "The Langham Residence",
        address: "400 Ayala Avenue, Unit 18C, Makati City",
        price: "₱154,490,000",
        priceRaw: 154490000,
        beds: 3,
        baths: 2,
        sqft: 2200,
        type: "Apartment",
        status: "Sold",
        img: "https://images.unsplash.com/photo-1578683010236-d716f9a3f461?w=800&h=550&fit=crop&auto=format",
        agent: "David Stirling",
        description: "White-glove pre-selling condominium on Ayala Avenue. Gracious room proportions, herringbone hardwood floors, and a formal dining room. Premium fit-out throughout. Pet-friendly building.",
        amenities: ["Doorman", "Live-in Caretaker", "Central Laundry", "Bike Storage", "Rooftop", "Cold Storage"],
        yearBuilt: 2020,
        parking: 0,
    },
];
const TYPES = ["All", "Apartment", "Villa", "Penthouse", "Townhouse"];
const STATUSES = ["All", "Available", "Reserved", "Sold"];
function CatalogPage({ agentName, onLogout }) {
    const [properties, setProperties] = useState([]);
    const [inquiries, setInquiries] = useState([]);
    const [reservations, setReservations] = useState([]);
    const [transactions, setTransactions] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [seeding, setSeeding] = useState(false);
    const [verifyingId, setVerifyingId] = useState(null);
    const [activeTab, setActiveTab] = useState("Catalog");
    const [showNotifs, setShowNotifs] = useState(false);
    const [search, setSearch] = useState("");
    const [typeFilter, setTypeFilter] = useState("All");
    const [statusFilter, setStatusFilter] = useState("All");
    const [sortBy, setSortBy] = useState("price-desc");
    const [selected, setSelected] = useState(null);
    const [view, setView] = useState("grid");
    async function loadAll() {
        setLoading(true);
        setError("");
        try {
            const [props, inqs, resvs, revs] = await Promise.all([
                HAVEN_API.fetchProperties(),
                HAVEN_API.fetchInquiries(),
                HAVEN_API.fetchReservations(),
                HAVEN_API.fetchRevenues(),
            ]);
            setProperties(props);
            setInquiries(inqs);
            setReservations(resvs);
            setTransactions(revs);
        } catch (err) {
            setError((err && err.message) || "Failed to load portal data from Supabase.");
        } finally {
            setLoading(false);
        }
    }
    useEffect(() => { loadAll(); }, []);
    async function handleStatusChange(id, newStatus) {
        setError("");
        try {
            const updatedRow = await HAVEN_API.updatePropertyStatus(id, newStatus);
            setProperties((prev) => prev.map((p) => (p.id === id ? { ...p, ...updatedRow } : p)));
            if (selected && selected.id === id) setSelected((prev) => ({ ...prev, ...updatedRow }));
        } catch (err) {
            setError((err && err.message) || "Could not update property status.");
        }
    }
    async function handleSeedProperties() {
        setSeeding(true);
        setError("");
        try {
            const seeded = await HAVEN_API.seedProperties();
            setProperties(seeded);
        } catch (err) {
            setError((err && err.message) || "Could not seed sample properties.");
        } finally {
            setSeeding(false);
        }
    }
    async function handleVerifyRevenue(id) {
        setVerifyingId(id);
        setError("");
        try {
            const updated = await HAVEN_API.verifyRevenue(id);
            setTransactions((prev) => prev.map((t) => (t.id === id ? updated : t)));
        } catch (err) {
            setError((err && err.message) || "Could not verify payment record.");
        } finally {
            setVerifyingId(null);
        }
    }
    const filtered = properties
        .filter((p) => {
        const q = search.toLowerCase();
        const matchesSearch = p.title.toLowerCase().includes(q) || p.address.toLowerCase().includes(q) || p.type.toLowerCase().includes(q);
        const matchesType = typeFilter === "All" || p.type === typeFilter;
        const matchesStatus = statusFilter === "All" || p.status === statusFilter;
        return matchesSearch && matchesType && matchesStatus;
    })
        .sort((a, b) => {
        if (sortBy === "price-asc")
            return a.priceRaw - b.priceRaw;
        if (sortBy === "price-desc")
            return b.priceRaw - a.priceRaw;
        return b.sqft - a.sqft;
    });
    const statusColor = {
        Available: "#6fcf97",
        Reserved: "#c9a96e",
        Sold: "#5a5248",
    };
    const statusBg = {
        Available: "#0d2a1a",
        Reserved: "#2a1f0a",
        Sold: "#1a1a1a",
    };
    const initials = agentName.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();
    const notifCount = inquiries.length + reservations.length;
    return (element("div", { className: "min-h-screen flex flex-col", style: { background: "#0a0a0a" } },
        element("header", { className: "flex items-center justify-between px-6 py-4 border-b sticky top-0 z-20", style: { background: "#111111", borderColor: "#2a2418" } },
            element("div", { className: "flex items-center gap-3" },
                element("div", { className: "w-7 h-7 rounded-sm flex items-center justify-center", style: { background: "#c9a96e" } },
                    element("svg", { width: "14", height: "14", viewBox: "0 0 14 14", fill: "none" },
                        element("path", { d: "M7 1L13 7L7 13L1 7L7 1Z", fill: "#0a0a0a" }))),
                element("span", { className: "font-semibold text-base tracking-widest", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, "HAVEN"),
                element("span", { className: "hidden sm:block text-xs px-2 py-0.5 rounded", style: { background: "#1e1e1e", color: "#7a6e58" } }, "Agent Portal")),
            element("nav", { className: "hidden md:flex items-center gap-6 text-sm", style: { color: "#7a6e58" } },
                ["Catalog", "My Listings", "Clients", "Analytics"].map((t) => (element("button", { type: "button", key: t, onClick: () => setActiveTab(t), className: "transition-colors", style: { color: activeTab === t ? "#c9a96e" : "#7a6e58", fontWeight: activeTab === t ? 600 : 400 } }, t)))),
            element("div", { className: "flex items-center gap-3 relative" },
                element("button", { type: "button", onClick: () => setShowNotifs(!showNotifs), "aria-label": "Notifications", className: "relative p-2 rounded-full transition-colors hover:bg-white/5" },
                    element("svg", { width: "18", height: "18", fill: "none", viewBox: "0 0 24 24", stroke: "#7a6e58", strokeWidth: "1.5" },
                        element("path", { strokeLinecap: "round", strokeLinejoin: "round", d: "M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" })),
                    notifCount > 0 && element("span", { className: "absolute top-1 right-1 w-2 h-2 rounded-full", style: { background: "#c9a96e" } })),
                showNotifs && (element("div", { className: "absolute right-0 top-12 w-72 rounded-xl border p-4 z-50", style: { background: "#111111", borderColor: "#2a2418", boxShadow: "0 12px 32px rgba(0,0,0,0.7)" } },
                    element("div", { className: "flex items-center justify-between mb-3" },
                        element("p", { className: "text-xs font-semibold uppercase tracking-widest", style: { color: "#c9a96e" } }, "Activity"),
                        element("button", { type: "button", onClick: () => setShowNotifs(false), className: "text-xs", style: { color: "#7a6e58" } }, "\u2715")),
                    notifCount === 0 ? element("p", { className: "text-xs py-3", style: { color: "#7a6e58" } }, "No new inquiries or reservations yet.") : element("div", { className: "flex flex-col gap-2 max-h-60 overflow-y-auto" },
                        inquiries.slice(0, 4).map((inq) => element("div", { key: inq.id, className: "p-2 rounded text-xs", style: { background: "#1a1a1a" } },
                            element("p", { className: "font-medium", style: { color: "#f0e6c8" } }, `Inquiry: ${inq.property_title || inq.propertyTitle}`),
                            element("p", { style: { color: "#7a6e58" } }, `${inq.name} \u00B7 ${inq.email}`))),
                        reservations.slice(0, 4).map((res) => element("div", { key: res.id, className: "p-2 rounded text-xs", style: { background: "#1a1a1a" } },
                            element("p", { className: "font-medium", style: { color: "#6fcf97" } }, `Reserved: ${res.property_title || res.propertyTitle}`),
                            element("p", { style: { color: "#7a6e58" } }, `${res.client_name || res.clientName} \u00B7 ${res.viewing_date || res.viewingDate}`)))))),
                element("div", { className: "flex items-center gap-2 cursor-pointer group", onClick: onLogout },
                    element("div", { className: "w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, initials),
                    element("span", { className: "hidden sm:block text-sm font-medium", style: { color: "#f0e6c8" } }, agentName),
                    element("svg", { width: "14", height: "14", fill: "none", viewBox: "0 0 24 24", stroke: "#7a6e58", strokeWidth: "1.5", className: "group-hover:stroke-red-400 transition-colors" },
                        element("path", { strokeLinecap: "round", strokeLinejoin: "round", d: "M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l-3 3m0 0l3 3m-3-3h12.75" }))))),
        element("div", { className: "flex md:hidden gap-2 px-6 pt-4 overflow-x-auto" },
            ["Catalog", "My Listings", "Clients", "Analytics"].map((t) => (element("button", { type: "button", key: t, onClick: () => setActiveTab(t), className: "px-3 py-1.5 rounded text-xs font-medium border flex-shrink-0", style: { borderColor: activeTab === t ? "#c9a96e" : "#2a2418", background: activeTab === t ? "#c9a96e" : "#111111", color: activeTab === t ? "#0a0a0a" : "#7a6e58" } }, t)))),
        error && element("div", { className: "mx-6 mt-4 p-3 rounded border text-xs flex items-center justify-between gap-3", style: { background: "#2a1215", borderColor: "#63292d", color: "#f87171" } },
            element("span", null, error),
            element("button", { type: "button", onClick: () => setError(""), className: "underline flex-shrink-0" }, "Dismiss")),
        activeTab === "My Listings" ? (element("main", { className: "px-6 py-6 flex-1 max-w-5xl w-full mx-auto" },
            element("h2", { className: "text-2xl mb-1", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, "My Listings"),
            element("p", { className: "text-sm mb-6", style: { color: "#7a6e58" } }, "Manage property availability across the portal"),
            properties.length === 0 ? (element("div", { className: "p-8 rounded-lg border text-center", style: { background: "#111111", borderColor: "#2a2418" } },
                element("p", { className: "text-sm mb-4", style: { color: "#7a6e58" } }, loading ? "Loading listings from Supabase..." : "No properties found in the database yet."),
                !loading && element("button", { type: "button", disabled: seeding, onClick: handleSeedProperties, className: "px-4 py-2 rounded text-xs font-semibold uppercase tracking-wider cursor-pointer", style: { background: "#c9a96e", color: "#0a0a0a", opacity: seeding ? 0.6 : 1 } }, seeding ? "Seeding Properties..." : "Load Sample Properties")))
            : element("div", { className: "flex flex-col gap-3" }, properties.map((p) => (element("div", { key: p.id, className: "flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-lg border", style: { background: "#111111", borderColor: "#2a2418" } },
                element("div", { className: "flex items-center gap-4 min-w-0" },
                    element("img", { src: p.img, alt: p.title, className: "w-16 h-12 rounded object-cover flex-shrink-0" }),
                    element("div", { className: "min-w-0" },
                        element("p", { className: "font-semibold text-sm truncate", style: { color: "#f0e6c8" } }, p.title),
                        element("p", { className: "text-xs truncate", style: { color: "#7a6e58" } }, `${p.price} \u00B7 Agent: ${p.agent}`))),
                element("div", { className: "flex items-center gap-2 flex-shrink-0" },
                    ["Available", "Reserved", "Sold"].map((st) => (element("button", { type: "button", key: st, onClick: () => handleStatusChange(p.id, st), className: "px-3 py-1.5 rounded text-xs font-medium border transition-all", style: { borderColor: p.status === st ? statusColor[st] : "#2a2418", background: p.status === st ? statusBg[st] : "#1a1a1a", color: p.status === st ? statusColor[st] : "#7a6e58" } }, st))))))))))
        : activeTab === "Clients" ? (element("main", { className: "px-6 py-6 flex-1 max-w-5xl w-full mx-auto" },
            element("h2", { className: "text-2xl mb-1", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, "Clients & Inquiries"),
            element("p", { className: "text-sm mb-6", style: { color: "#7a6e58" } }, `${inquiries.length} inquiries \u00B7 ${reservations.length} reservations`),
            inquiries.length === 0 && reservations.length === 0 ? (element("div", { className: "p-10 rounded-lg border text-center", style: { background: "#111111", borderColor: "#2a2418", color: "#7a6e58" } }, "No client inquiries or reservations recorded yet.")) : (element("div", { className: "grid grid-cols-1 md:grid-cols-2 gap-5" },
                element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
                    element("p", { className: "text-xs tracking-widest uppercase mb-4", style: { color: "#c9a96e" } }, "Recent Inquiries"),
                    inquiries.length === 0 ? element("p", { className: "text-xs", style: { color: "#7a6e58" } }, "None yet.") : element("div", { className: "flex flex-col gap-3" }, inquiries.map((inq) => element("div", { key: inq.id, className: "p-3 rounded border", style: { background: "#1a1a1a", borderColor: "#2a2418" } },
                        element("p", { className: "text-sm font-semibold", style: { color: "#f0e6c8" } }, inq.name),
                        element("p", { className: "text-xs", style: { color: "#c9a96e" } }, inq.property_title || inq.propertyTitle),
                        element("p", { className: "text-xs mt-1", style: { color: "#7a6e58" } }, `${inq.email} \u00B7 ${inq.phone}`),
                        element("p", { className: "text-xs mt-2", style: { color: "#a09080" } }, inq.message))))),
                element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
                    element("p", { className: "text-xs tracking-widest uppercase mb-4", style: { color: "#c9a96e" } }, "Reservations"),
                    reservations.length === 0 ? element("p", { className: "text-xs", style: { color: "#7a6e58" } }, "None yet.") : element("div", { className: "flex flex-col gap-3" }, reservations.map((res) => element("div", { key: res.id, className: "p-3 rounded border", style: { background: "#1a1a1a", borderColor: "#2a2418" } },
                        element("p", { className: "text-sm font-semibold", style: { color: "#f0e6c8" } }, res.client_name || res.clientName),
                        element("p", { className: "text-xs", style: { color: "#6fcf97" } }, res.property_title || res.propertyTitle),
                        element("p", { className: "text-xs mt-1", style: { color: "#7a6e58" } }, `Viewing: ${res.viewing_date || res.viewingDate || "TBD"} \u00B7 ${res.client_email || res.clientEmail}`)))))))))
        : activeTab === "Analytics" ? (element("main", { className: "px-6 py-6 flex-1 max-w-5xl w-full mx-auto" },
            element("h2", { className: "text-2xl mb-1", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, "Portfolio Analytics"),
            element("p", { className: "text-sm mb-6", style: { color: "#7a6e58" } }, "Live metrics across listings, inquiries, and verified revenue"),
            element("div", { className: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6" }, [
                { label: "Total Portfolio Value", value: `₱${properties.reduce((s, p) => s + p.priceRaw, 0).toLocaleString("en-PH")}` },
                { label: "Available Listings", value: `${properties.filter((p) => p.status === "Available").length} / ${properties.length}` },
                { label: "Client Inquiries", value: String(inquiries.length) },
                { label: "Verified Revenue", value: `₱${transactions.filter((t) => t.verified).reduce((s, t) => s + Number(t.total_revenue || 0), 0).toLocaleString("en-PH")}` },
            ].map(({ label, value }) => (element("div", { key: label, className: "p-5 rounded-lg border", style: { background: "#111111", borderColor: "#2a2418" } },
                element("p", { className: "text-xs mb-2", style: { color: "#7a6e58" } }, label),
                element("p", { className: "text-xl font-semibold", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, value))))),
            element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
                element("p", { className: "text-xs tracking-widest uppercase mb-4", style: { color: "#c9a96e" } }, `Revenue Ledger (${transactions.length})`),
                transactions.length === 0 ? element("p", { className: "text-xs", style: { color: "#7a6e58" } }, "No revenue transactions recorded yet.")
                : element("div", { className: "flex flex-col gap-3" }, transactions.map((t) => element("div", { key: t.id, className: "p-3 rounded border flex flex-col sm:flex-row sm:items-center justify-between gap-3", style: { background: "#1a1a1a", borderColor: "#2a2418" } },
                    element("div", null,
                        element("p", { className: "text-sm font-semibold", style: { color: "#f0e6c8" } }, `${t.property_title || "Property"} \u00B7 ${t.client_name || "Client"}`),
                        element("p", { className: "text-xs mt-0.5", style: { color: "#7a6e58" } }, `${t.mode_type || "Payment"} \u00B7 Ref: ${t.ref_no || "N/A"} \u00B7 Total: ₱${Number(t.total_revenue || 0).toLocaleString("en-PH")}`)),
                    t.verified ? element("span", { className: "text-xs px-2.5 py-1 rounded font-medium flex-shrink-0", style: { background: "#0d2a1a", color: "#6fcf97" } }, "Verified")
                    : element("button", { type: "button", disabled: verifyingId === t.id, onClick: () => handleVerifyRevenue(t.id), className: "px-3 py-1.5 rounded text-xs font-semibold cursor-pointer flex-shrink-0", style: { background: "#c9a96e", color: "#0a0a0a", opacity: verifyingId === t.id ? 0.6 : 1 } }, verifyingId === t.id ? "Verifying..." : "Verify Payment")))))))
        : (element(fragment, null,
            element("div", { className: "px-6 pt-6 pb-4" },
                element("div", { className: "flex flex-col sm:flex-row sm:items-end justify-between gap-4" },
                    element("div", null,
                        element("h2", { className: "text-2xl", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, "Property Catalog"),
                        element("p", { className: "text-sm mt-0.5", style: { color: "#7a6e58" } },
                            filtered.length,
                            " ",
                            filtered.length === 1 ? "listing" : "listings",
                            " found")),
                    element("div", { className: "flex items-center gap-2" },
                        element("button", { type: "button", onClick: loadAll, className: "px-3 py-1.5 rounded text-xs border transition-colors cursor-pointer", style: { borderColor: "#2a2418", background: "#111111", color: "#c9a96e" } }, loading ? "Loading..." : "Refresh"),
                        element("button", { type: "button", onClick: () => setView("grid"), "aria-label": "Grid view", className: "p-2 rounded transition-colors", style: { background: view === "grid" ? "#c9a96e" : "transparent", color: view === "grid" ? "#0a0a0a" : "#7a6e58" } },
                            element("svg", { width: "16", height: "16", fill: "currentColor", viewBox: "0 0 16 16" },
                                element("path", { d: "M1 2a1 1 0 011-1h2a1 1 0 011 1v2a1 1 0 01-1 1H2a1 1 0 01-1-1V2zm5 0a1 1 0 011-1h2a1 1 0 011 1v2a1 1 0 01-1 1H7a1 1 0 01-1-1V2zm5 0a1 1 0 011-1h2a1 1 0 011 1v2a1 1 0 01-1 1h-2a1 1 0 01-1-1V2zM1 7a1 1 0 011-1h2a1 1 0 011 1v2a1 1 0 01-1 1H2a1 1 0 01-1-1V7zm5 0a1 1 0 011-1h2a1 1 0 011 1v2a1 1 0 01-1 1H7a1 1 0 01-1-1V7zm5 0a1 1 0 011-1h2a1 1 0 011 1v2a1 1 0 01-1 1h-2a1 1 0 01-1-1V7zM1 12a1 1 0 011-1h2a1 1 0 011 1v2a1 1 0 01-1 1H2a1 1 0 01-1-1v-2zm5 0a1 1 0 011-1h2a1 1 0 011 1v2a1 1 0 01-1 1H7a1 1 0 01-1-1v-2zm5 0a1 1 0 011-1h2a1 1 0 011 1v2a1 1 0 01-1 1h-2a1 1 0 01-1-1v-2z" }))),
                        element("button", { type: "button", onClick: () => setView("list"), "aria-label": "List view", className: "p-2 rounded transition-colors", style: { background: view === "list" ? "#c9a96e" : "transparent", color: view === "list" ? "#0a0a0a" : "#7a6e58" } },
                            element("svg", { width: "16", height: "16", fill: "currentColor", viewBox: "0 0 16 16" },
                                element("path", { fillRule: "evenodd", d: "M2.5 12a.5.5 0 01.5-.5h10a.5.5 0 010 1H3a.5.5 0 01-.5-.5zm0-4a.5.5 0 01.5-.5h10a.5.5 0 010 1H3a.5.5 0 01-.5-.5zm0-4a.5.5 0 01.5-.5h10a.5.5 0 010 1H3a.5.5 0 01-.5-.5z" })))))),
            element("div", { className: "px-6 pb-5 flex flex-col sm:flex-row gap-3 flex-wrap" },
                element("div", { className: "relative flex-1 min-w-48 max-w-xs" },
                    element("svg", { width: "14", height: "14", fill: "none", viewBox: "0 0 24 24", stroke: "#7a6e58", strokeWidth: "2", className: "absolute left-3 top-1/2 -translate-y-1/2" },
                        element("path", { strokeLinecap: "round", strokeLinejoin: "round", d: "M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" })),
                    element("input", { type: "text", placeholder: "Search address, name\u2026", value: search, onChange: (e) => setSearch(e.target.value), className: "w-full pl-9 pr-4 py-2.5 rounded text-sm border outline-none transition-all", style: { borderColor: "#2a2418", background: "#111111", color: "#f0e6c8" }, onFocus: (e) => (e.target.style.borderColor = "#c9a96e"), onBlur: (e) => (e.target.style.borderColor = "#2a2418") })),
                element("div", { className: "flex gap-2 flex-wrap" }, TYPES.map((t) => (element("button", { type: "button", key: t, onClick: () => setTypeFilter(t), className: "px-3 py-2 rounded text-xs font-medium border transition-all", style: {
                        borderColor: typeFilter === t ? "#c9a96e" : "#2a2418",
                        background: typeFilter === t ? "#c9a96e" : "#111111",
                        color: typeFilter === t ? "#0a0a0a" : "#7a6e58",
                    } }, t)))),
                element("div", { className: "flex gap-2 flex-wrap" }, STATUSES.map((s) => (element("button", { type: "button", key: s, onClick: () => setStatusFilter(s), className: "px-3 py-2 rounded text-xs font-medium border transition-all", style: {
                        borderColor: statusFilter === s ? "#c9a96e" : "#2a2418",
                        background: statusFilter === s ? "#c9a96e" : "#111111",
                        color: statusFilter === s ? "#0a0a0a" : "#7a6e58",
                    } }, s)))),
                element("select", { value: sortBy, onChange: (e) => setSortBy(e.target.value), className: "px-3 py-2 rounded text-xs border outline-none cursor-pointer", style: { borderColor: "#2a2418", background: "#111111", color: "#f0e6c8" } },
                    element("option", { value: "price-desc" }, "Price: High \u2192 Low"),
                    element("option", { value: "price-asc" }, "Price: Low \u2192 High"),
                    element("option", { value: "sqft" }, "Area: Largest"))),
            element("main", { className: "px-6 pb-10 flex-1" }, filtered.length === 0 ? (element("div", { className: "flex flex-col items-center justify-center py-24", style: { color: "#7a6e58" } },
                element("svg", { width: "40", height: "40", fill: "none", viewBox: "0 0 24 24", stroke: "currentColor", strokeWidth: "1" },
                    element("path", { strokeLinecap: "round", strokeLinejoin: "round", d: "M2.25 12l8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75" })),
                element("p", { className: "mt-3 text-sm" }, "No properties match your filters."))) : view === "grid" ? (element("div", { className: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5" }, filtered.map((p) => (element(PropertyCard, { key: p.id, property: p, onClick: () => setSelected(p), statusColor: statusColor, statusBg: statusBg }))))) : (element("div", { className: "flex flex-col gap-3" }, filtered.map((p) => (element(PropertyRow, { key: p.id, property: p, onClick: () => setSelected(p), statusColor: statusColor, statusBg: statusBg })))))),
            selected && (element(PropertyModal, { property: selected, onClose: () => setSelected(null), statusColor: statusColor, statusBg: statusBg, onStatusChange: handleStatusChange }))))));
}
function PropertyCard({ property: p, onClick, statusColor, statusBg, }) {
    return (element("div", { onClick: onClick, className: "rounded-lg overflow-hidden border cursor-pointer group transition-all hover:-translate-y-0.5 hover:shadow-lg", style: { background: "#111111", borderColor: "#2a2418", boxShadow: "0 0 0 0 transparent" } },
        element("div", { className: "relative overflow-hidden", style: { height: 200, background: "#1a1a1a" } },
            element("img", { src: p.img, alt: p.title, className: "w-full h-full object-cover transition-transform duration-500 group-hover:scale-105 opacity-80" }),
            element("div", { className: "absolute top-3 left-3" },
                element("span", { className: "text-xs font-semibold px-2 py-1 rounded", style: { background: statusBg[p.status], color: statusColor[p.status] } }, p.status)),
            element("div", { className: "absolute top-3 right-3" },
                element("span", { className: "text-xs px-2 py-1 rounded", style: { background: "rgba(0,0,0,0.7)", color: "#c9a96e", border: "1px solid #2a2418" } }, p.type))),
        element("div", { className: "p-4" },
            element("h3", { className: "font-semibold text-sm leading-tight mb-1", style: { color: "#f0e6c8" } }, p.title),
            element("p", { className: "text-xs mb-3 truncate", style: { color: "#7a6e58" } }, p.address),
            element("p", { className: "text-lg font-semibold mb-3", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, p.price),
            element("div", { className: "flex items-center gap-4 text-xs", style: { color: "#7a6e58" } },
                element("span", { className: "flex items-center gap-1" },
                    element("svg", { width: "12", height: "12", fill: "none", viewBox: "0 0 24 24", stroke: "currentColor", strokeWidth: "1.5" },
                        element("path", { strokeLinecap: "round", strokeLinejoin: "round", d: "M2.25 12l8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75" })),
                    p.beds,
                    " bd"),
                element("span", { className: "flex items-center gap-1" },
                    element("svg", { width: "12", height: "12", fill: "none", viewBox: "0 0 24 24", stroke: "currentColor", strokeWidth: "1.5" },
                        element("path", { strokeLinecap: "round", strokeLinejoin: "round", d: "M8.25 21v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21m0 0h4.5V3.545M12.75 21h7.5V10.75M2.25 21h1.5m18 0h-18M2.25 9l4.5-1.636M18.75 3l-1.5.545m0 6.205l3 1m1.5.5l-1.5-.5M6.75 7.364V3h-3v18m3-13.636l10.5-3.819" })),
                    p.baths,
                    " ba"),
                element("span", null,
                    p.sqft.toLocaleString(),
                    " ft\u00B2")),
            element("div", { className: "mt-3 pt-3 border-t flex items-center justify-between", style: { borderColor: "#1e1e1e" } },
                element("span", { className: "text-xs", style: { color: "#7a6e58" } },
                    "Agent: ",
                    p.agent.split(" ")[0]),
                element("span", { className: "text-xs font-medium", style: { color: "#c9a96e" } }, "View details \u2192")))));
}
function PropertyRow({ property: p, onClick, statusColor, statusBg, }) {
    return (element("div", { onClick: onClick, className: "flex gap-4 rounded-lg border cursor-pointer transition-all hover:border-amber-700/40 overflow-hidden", style: { background: "#111111", borderColor: "#2a2418" } },
        element("div", { className: "relative flex-shrink-0 w-36 h-24", style: { background: "#1a1a1a" } },
            element("img", { src: p.img, alt: p.title, className: "w-full h-full object-cover opacity-80" })),
        element("div", { className: "flex-1 py-3 pr-4 flex flex-col justify-between min-w-0" },
            element("div", { className: "flex items-start justify-between gap-2" },
                element("div", { className: "min-w-0" },
                    element("p", { className: "font-semibold text-sm truncate", style: { color: "#f0e6c8" } }, p.title),
                    element("p", { className: "text-xs truncate mt-0.5", style: { color: "#7a6e58" } }, p.address)),
                element("span", { className: "flex-shrink-0 text-xs font-semibold px-2 py-0.5 rounded", style: { background: statusBg[p.status], color: statusColor[p.status] } }, p.status)),
            element("div", { className: "flex items-center gap-4 mt-1" },
                element("span", { className: "font-semibold text-base", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, p.price),
                element("span", { className: "text-xs", style: { color: "#7a6e58" } },
                    p.beds,
                    "bd \u00B7 ",
                    p.baths,
                    "ba \u00B7 ",
                    p.sqft.toLocaleString(),
                    " ft\u00B2"),
                element("span", { className: "text-xs hidden sm:block", style: { color: "#7a6e58" } }, p.type)))));
}

return CatalogPage;})();

const CustomerFlow=(()=>{
// ─── Types ────────────────────────────────────────────────────────────────────
// ─── Static property data ─────────────────────────────────────────────────────
const PROPERTIES = [
    {
        id: 1, title: "The Meridian Penthouse",
        address: "88 Skyline Blvd PH4, Bonifacio Global City, Taguig",
        price: "₱272,600,000", priceRaw: 272600000,
        beds: 4, baths: 4, sqft: 3800, type: "Penthouse", status: "Available",
        img: "https://images.unsplash.com/photo-1628744876497-eb30460be9f6?w=800&h=550&fit=crop&auto=format",
        agent: "Victoria Ashworth",
        description: "A breathtaking full-floor penthouse crowning BGC's most coveted address. 12-ft ceilings, wraparound terraces with panoramic city views, chef's kitchen in Calacatta marble.",
        amenities: ["Rooftop Pool", "Concierge 24/7", "Private Elevator", "Wine Cellar", "Gym", "Valet Parking"],
        yearBuilt: 2022, parking: 2,
    },
    {
        id: 2, title: "Westbrook Garden Villa",
        address: "14 Elmwood Lane, Alabang, Muntinlupa",
        price: "₱179,840,000", priceRaw: 179840000,
        beds: 5, baths: 5, sqft: 5200, type: "Villa", status: "Available",
        img: "https://images.unsplash.com/photo-1638885930125-85350348d266?w=800&h=550&fit=crop&auto=format",
        agent: "Marcus Reinholt",
        description: "Secluded estate on 1.4 acres of manicured grounds. Georgian architecture restored with contemporary interiors. Heated pool, pool house, and wine cave.",
        amenities: ["Heated Pool", "Pool House", "Wine Cave", "Home Theater", "Guest Suite", "3-Car Garage"],
        yearBuilt: 1998, parking: 3,
    },
    {
        id: 3, title: "Harbor Loft 12B",
        address: "200 Pier Street Unit 12B, Pasay City, Metro Manila",
        price: "₱81,480,000", priceRaw: 81480000,
        beds: 2, baths: 2, sqft: 1680, type: "Apartment", status: "Available",
        img: "https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?w=800&h=550&fit=crop&auto=format",
        agent: "Nadia Osei",
        description: "Industrial-chic waterfront loft with exposed concrete ceilings, floor-to-ceiling windows, and direct bay views. Open-plan living with custom kitchen island.",
        amenities: ["Waterfront Views", "Rooftop Deck", "Dog Run", "Bike Storage", "Doorman", "Storage Unit"],
        yearBuilt: 2019, parking: 1,
    },
    {
        id: 4, title: "Clarendon Row House",
        address: "52 Clarendon Street, San Antonio Village, Makati",
        price: "₱117,950,000", priceRaw: 117950000,
        beds: 4, baths: 3, sqft: 3100, type: "Townhouse", status: "Available",
        img: "https://images.unsplash.com/photo-1503174971373-b1f69850bded?w=800&h=550&fit=crop&auto=format",
        agent: "James Calloway",
        description: "A pristine Makati townhouse spanning five floors. Reclaimed oak flooring, original crown moldings paired with modern kitchen. Private cobblestone courtyard and rooftop garden.",
        amenities: ["Private Courtyard", "Rooftop Garden", "Fireplace", "Chef's Kitchen", "Smart Home", "Basement"],
        yearBuilt: 1995, parking: 1,
    },
    {
        id: 5, title: "Azure Sky 32A",
        address: "1 Marina Drive Unit 32A, Mall of Asia Complex, Pasay",
        price: "₱314,580,000", priceRaw: 314580000,
        beds: 3, baths: 3, sqft: 2900, type: "Penthouse", status: "Available",
        img: "https://images.unsplash.com/photo-1628745277862-bc0b2d68c50c?w=800&h=550&fit=crop&auto=format",
        agent: "Sofia Mendes",
        description: "Iconic Manila Bay penthouse with sunset and ocean views from every room. Italian porcelain flooring, Sub-Zero and Wolf appliances, private plunge pool on wraparound terrace.",
        amenities: ["Private Plunge Pool", "Bay Views", "Spa", "Concierge", "Private Beach Club", "EV Charging"],
        yearBuilt: 2023, parking: 2,
    },
    {
        id: 6, title: "The Langham Residence",
        address: "400 Ayala Avenue Unit 18C, Makati City",
        price: "₱154,490,000", priceRaw: 154490000,
        beds: 3, baths: 2, sqft: 2200, type: "Apartment", status: "Available",
        img: "https://images.unsplash.com/photo-1578683010236-d716f9a3f461?w=800&h=550&fit=crop&auto=format",
        agent: "David Stirling",
        description: "White-glove condominium on Ayala Avenue. Herringbone hardwood floors, formal dining room, premium fit-out throughout. Pet-friendly building.",
        amenities: ["Doorman", "Live-in Caretaker", "Central Laundry", "Bike Storage", "Rooftop", "Cold Storage"],
        yearBuilt: 2020, parking: 0,
    },
];
// ─── Main Component ───────────────────────────────────────────────────────────
function CustomerFlow({ agentName, userRole, rbacNotice, onDismissNotice, onLogout }) {
    const [properties, setProperties] = useState([]);
    const [loadingProps, setLoadingProps] = useState(true);
    const [loadErr, setLoadErr] = useState("");
    const [step, setStep] = useState("catalogue");
    const [selectedProperty, setSelectedProperty] = useState(null);
    const [inquirySent, setInquirySent] = useState(false);
    const [reservationData, setReservationData] = useState({});
    const [paymentData, setPaymentData] = useState({ dpPercent: "10", interestRate: "6.5", termYears: "20" });
    const [modeData, setModeData] = useState({ modeType: "Bank Transfer" });
    const [search, setSearch] = useState("");
    const [typeFilter, setTypeFilter] = useState("All");
    useEffect(() => {
        let activeLoad = true;
        setLoadingProps(true);
        setLoadErr("");
        HAVEN_API.fetchProperties()
            .then((rows) => { if (activeLoad) setProperties(rows); })
            .catch((err) => { if (activeLoad) setLoadErr((err && err.message) || "Failed to load properties."); })
            .finally(() => { if (activeLoad) setLoadingProps(false); });
        return () => { activeLoad = false; };
    }, []);
    const initials = agentName.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();
    const STEP_ORDER = ["catalogue", "communicate", "reserve", "payment", "payment-mode", "revenue"];
    const stepIdx = STEP_ORDER.indexOf(step);
    const stepLabels = {
        catalogue: "Catalogue",
        communicate: "Communicate",
        reserve: "Reserve",
        payment: "Down Payment",
        "payment-mode": "Mode of Payment",
        revenue: "Revenue",
    };
    const filtered = properties.filter((p) => {
        const q = search.toLowerCase();
        const matchSearch = p.title.toLowerCase().includes(q) || p.address.toLowerCase().includes(q);
        const matchType = typeFilter === "All" || p.type === typeFilter;
        return matchSearch && matchType;
    });
    return (element("div", { className: "min-h-screen flex flex-col", style: { background: "#0a0a0a" } },
        element("header", { className: "flex items-center justify-between px-6 py-4 border-b sticky top-0 z-20", style: { background: "#111111", borderColor: "#2a2418" } },
            element("div", { className: "flex items-center gap-3" },
                element("div", { className: "w-7 h-7 rounded-sm flex items-center justify-center", style: { background: "#c9a96e" } },
                    element("svg", { width: "14", height: "14", viewBox: "0 0 14 14", fill: "none" },
                        element("path", { d: "M7 1L13 7L7 13L1 7L7 1Z", fill: "#0a0a0a" }))),
                element("span", { style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e", letterSpacing: "0.1em", fontSize: 16, fontWeight: 600 } }, "HAVEN"),
                element("span", { className: "hidden sm:block text-xs px-2 py-0.5 rounded", style: { background: "#1e1e1e", color: "#7a6e58" } }, "Customer View")),
            element("div", { className: "hidden md:flex items-center gap-1" }, STEP_ORDER.map((s, i) => (element("div", { key: s, className: "flex items-center" },
                element("button", { onClick: () => {
                        if (i <= stepIdx)
                            setStep(s);
                    }, className: "text-xs px-2 py-1 rounded transition-all", style: {
                        color: s === step ? "#c9a96e" : i < stepIdx ? "#7a6e58" : "#3a3228",
                        fontWeight: s === step ? 600 : 400,
                        cursor: i <= stepIdx ? "pointer" : "default",
                    } }, stepLabels[s]),
                i < STEP_ORDER.length - 1 && (element("span", { className: "text-xs mx-0.5", style: { color: "#2a2418" } }, "\u203A")))))),
            element("div", { className: "flex items-center gap-3" },
                element("div", { className: "flex items-center gap-2 cursor-pointer", onClick: onLogout },
                    element("div", { className: "w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, initials),
                    element("span", { className: "hidden sm:block text-sm", style: { color: "#f0e6c8" } }, agentName)))),
        element("div", { className: "h-0.5", style: { background: "#1a1a1a" } },
            element("div", { className: "h-full transition-all duration-500", style: {
                    background: "linear-gradient(90deg, #c9a96e, #e8c98a)",
                    width: `${((stepIdx + 1) / STEP_ORDER.length) * 100}%`,
                } })),
        element("main", { className: "flex-1 p-6 max-w-5xl mx-auto w-full" },
            rbacNotice && (element("div", { className: "mb-5 px-4 py-3 rounded-lg border flex items-center justify-between gap-3 text-xs", style: { background: "#1a0a0a", borderColor: "#3a1515", color: "#f87171" } },
                element("span", null, rbacNotice),
                element("button", { type: "button", onClick: onDismissNotice, style: { color: "#f87171" } }, "\u2715"))),
            step === "catalogue" && (element("div", null,
                element(StepHeader, { step: 1, total: 6, title: "Browse Catalogue", sub: "Select a property to proceed" }),
                element("div", { className: "flex gap-3 mb-5 flex-wrap" },
                    element("input", { placeholder: "Search properties\u2026", value: search, onChange: (e) => setSearch(e.target.value), className: "flex-1 min-w-48 px-4 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#111111", color: "#f0e6c8" }, onFocus: (e) => (e.target.style.borderColor = "#c9a96e"), onBlur: (e) => (e.target.style.borderColor = "#2a2418") }),
                    ["All", "Apartment", "Villa", "Penthouse", "Townhouse"].map((t) => (element("button", { key: t, onClick: () => setTypeFilter(t), className: "px-3 py-2 rounded text-xs font-medium border transition-all", style: {
                            borderColor: typeFilter === t ? "#c9a96e" : "#2a2418",
                            background: typeFilter === t ? "#c9a96e" : "#111111",
                            color: typeFilter === t ? "#0a0a0a" : "#7a6e58",
                        } }, t)))),
                element("div", { className: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" },
                    loadingProps ? element("div", { className: "col-span-full py-12 text-center text-sm", style: { color: "#7a6e58" } }, "Loading available properties...")
                    : loadErr ? element("div", { className: "col-span-full p-4 rounded border text-xs", style: { background: "#2a1215", borderColor: "#63292d", color: "#f87171" } }, loadErr)
                    : filtered.length === 0 ? element("div", { className: "col-span-full py-12 text-center text-sm", style: { color: "#7a6e58" } }, "No properties available yet.")
                    : filtered.map((p) => (element("div", { key: p.id, onClick: () => { setSelectedProperty(p); setStep("communicate"); setInquirySent(false); }, className: "rounded-lg border overflow-hidden cursor-pointer group transition-all hover:-translate-y-0.5 hover:shadow-lg", style: { background: "#111111", borderColor: "#2a2418" } },
                    element("div", { className: "relative overflow-hidden", style: { height: 180, background: "#1a1a1a" } },
                        element("img", { src: p.img, alt: p.title, className: "w-full h-full object-cover opacity-75 group-hover:scale-105 transition-transform duration-500" }),
                        element("div", { className: "absolute top-3 right-3 text-xs px-2 py-0.5 rounded font-semibold", style: { background: "#0d2a1a", color: "#6fcf97" } }, "Available")),
                    element("div", { className: "p-4" },
                        element("p", { className: "font-semibold text-sm", style: { color: "#f0e6c8" } }, p.title),
                        element("p", { className: "text-xs truncate mt-0.5 mb-2", style: { color: "#7a6e58" } }, p.address),
                        element("p", { className: "text-base font-semibold", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, p.price),
                        element("div", { className: "flex gap-3 mt-2 text-xs", style: { color: "#5a5248" } },
                            element("span", null,
                                p.beds,
                                "bd"),
                            element("span", null,
                                p.baths,
                                "ba"),
                            element("span", null,
                                p.sqft.toLocaleString(),
                                " ft\u00B2"),
                            element("span", { className: "ml-auto", style: { color: "#c9a96e" } }, "Inquire \u2192"))))))))),
            step === "communicate" && selectedProperty && (element("div", null,
                element(StepHeader, { step: 2, total: 6, title: "Communicate with Agent", sub: `Inquiry for ${selectedProperty.title}` }),
                element("button", { onClick: () => setStep("catalogue"), className: "text-xs mb-5 flex items-center gap-1", style: { color: "#7a6e58" } }, "\u2190 Back to catalogue"),
                element("div", { className: "grid grid-cols-1 md:grid-cols-2 gap-5" },
                    element("div", { className: "rounded-lg border overflow-hidden", style: { background: "#111111", borderColor: "#2a2418" } },
                        element("div", { style: { height: 180, background: "#1a1a1a" } },
                            element("img", { src: selectedProperty.img, alt: selectedProperty.title, className: "w-full h-full object-cover opacity-75" })),
                        element("div", { className: "p-4" },
                            element("p", { className: "font-semibold", style: { color: "#f0e6c8" } }, selectedProperty.title),
                            element("p", { className: "text-xs mt-0.5 mb-3", style: { color: "#7a6e58" } }, selectedProperty.address),
                            element("p", { className: "text-lg font-semibold mb-3", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, selectedProperty.price),
                            element("p", { className: "text-xs leading-relaxed", style: { color: "#7a6e58" } }, selectedProperty.description),
                            element("div", { className: "mt-4 pt-3 border-t", style: { borderColor: "#2a2418" } },
                                element("div", { className: "flex items-center gap-2" },
                                    element("div", { className: "w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold", style: { background: "#c9a96e", color: "#0a0a0a" } }, selectedProperty.agent.split(" ").map(w => w[0]).join("")),
                                    element("div", null,
                                        element("p", { className: "text-xs font-semibold", style: { color: "#f0e6c8" } }, selectedProperty.agent),
                                        element("p", { className: "text-xs", style: { color: "#7a6e58" } }, "Listing Agent")))))),
                    element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } }, inquirySent ? (element("div", null,
                        element("p", { className: "text-xs tracking-widest uppercase mb-4", style: { color: "#c9a96e" } }, "Conversation"),
                        element("div", { className: "space-y-3 mb-6" },
                            element(ChatBubble, { from: "agent", name: selectedProperty.agent },
                                "Hello! Thank you for your interest in ",
                                selectedProperty.title,
                                ". I would love to schedule a viewing at your convenience. When are you available?"),
                            element(ChatBubble, { from: "customer", name: agentName }, "I am interested in viewing the property this weekend. What time works best?"),
                            element(ChatBubble, { from: "agent", name: selectedProperty.agent }, "Saturday at 2:00 PM works perfectly. I will send a confirmation to your email. Shall we proceed to reservation?")),
                        element("button", { onClick: () => setStep("reserve"), className: "w-full py-3 rounded text-sm font-semibold transition-all", style: { background: "#c9a96e", color: "#0a0a0a" } }, "Proceed to Reservation \u2192"))) : (element(InquiryForm, { agentName: selectedProperty.agent, propertyId: selectedProperty.id, propertyTitle: selectedProperty.title, onSend: () => setInquirySent(true) })))))),
            step === "reserve" && selectedProperty && (element("div", null,
                element(StepHeader, { step: 3, total: 6, title: "Reserve Property", sub: "Hold the property for 48 hours" }),
                element("button", { onClick: () => setStep("communicate"), className: "text-xs mb-5", style: { color: "#7a6e58" } }, "\u2190 Back"),
                element("div", { className: "grid grid-cols-1 md:grid-cols-2 gap-5" },
                    element(PropertySummaryCard, { p: selectedProperty }),
                    element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
                        element("p", { className: "text-xs tracking-widest uppercase mb-4", style: { color: "#c9a96e" } }, "Reservation Details"),
                        element("div", { className: "p-3 rounded mb-4 text-xs leading-relaxed", style: { background: "#1a1500", border: "1px solid #2a2418", color: "#a08050" } }, "\u26A0 Submitting holds the property for 48 hrs. A signed agreement is required to confirm."),
                        element(ReservationForm, { property: selectedProperty, data: reservationData, onChange: setReservationData, onSubmit: (created) => { setReservationData((prev) => ({ ...prev, id: created && created.id })); setStep("payment"); } }))))),
            step === "payment" && selectedProperty && (element("div", null,
                element(StepHeader, { step: 4, total: 6, title: "Down Payment", sub: "Submit initial payment to confirm reservation" }),
                element("button", { onClick: () => setStep("reserve"), className: "text-xs mb-5", style: { color: "#7a6e58" } }, "\u2190 Back"),
                element("div", { className: "grid grid-cols-1 md:grid-cols-2 gap-5" },
                    element(PropertySummaryCard, { p: selectedProperty, showPrice: true }),
                    element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
                        element("p", { className: "text-xs tracking-widest uppercase mb-4", style: { color: "#c9a96e" } }, "Down Payment"),
                        element(DownPaymentForm, { property: selectedProperty, data: paymentData, onChange: setPaymentData, onSubmit: () => setStep("payment-mode") }))))),
            step === "payment-mode" && selectedProperty && (element("div", null,
                element(StepHeader, { step: 5, total: 6, title: "Mode of Payment", sub: "Select how you will transfer the down payment" }),
                element("button", { onClick: () => setStep("payment"), className: "text-xs mb-5", style: { color: "#7a6e58" } }, "\u2190 Back"),
                element("div", { className: "grid grid-cols-1 md:grid-cols-2 gap-5" },
                    element(PaymentSummaryCard, { p: selectedProperty, paymentData: paymentData }),
                    element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
                        element("p", { className: "text-xs tracking-widest uppercase mb-4", style: { color: "#c9a96e" } }, "Payment Mode"),
                        element(ModeOfPaymentForm, { property: selectedProperty, paymentData: paymentData, reservationData: reservationData, data: modeData, onChange: setModeData, onSubmit: () => setStep("revenue") }))))),
            step === "revenue" && selectedProperty && (element(RevenueComputation, { property: selectedProperty, paymentData: paymentData, modeData: modeData, reservationData: reservationData, onReset: () => { setStep("catalogue"); setSelectedProperty(null); setPaymentData({ dpPercent: "10", interestRate: "6.5", termYears: "20" }); setModeData({ modeType: "Bank Transfer" }); setReservationData({}); } })))));
}
// ─── Sub-components ──────────────────────────────────────────────────────────
function StepHeader({ step, total, title, sub }) {
    return (element("div", { className: "mb-6" },
        element("p", { className: "text-xs tracking-widest uppercase mb-1", style: { color: "#c9a96e" } },
            "Step ",
            step,
            " of ",
            total),
        element("h2", { style: { fontFamily: "'DM Serif Display', serif", color: "#f0e6c8", fontSize: 24, fontWeight: 300 } }, title),
        element("p", { className: "text-sm mt-0.5", style: { color: "#7a6e58" } }, sub)));
}
function ChatBubble({ from, name, children }) {
    const isAgent = from === "agent";
    return (element("div", { className: `flex gap-2 ${isAgent ? "" : "flex-row-reverse"}` },
        element("div", { className: "w-7 h-7 rounded-full flex-shrink-0 flex items-center justify-center text-xs font-bold", style: { background: isAgent ? "#2a2418" : "#c9a96e", color: isAgent ? "#c9a96e" : "#0a0a0a" } }, name.split(" ").map(w => w[0]).join("").slice(0, 2)),
        element("div", { className: `max-w-[80%] rounded-xl px-3 py-2 text-xs leading-relaxed`, style: { background: isAgent ? "#1a1a1a" : "#2a2010", color: isAgent ? "#a09080" : "#d4b97a", borderRadius: isAgent ? "4px 14px 14px 14px" : "14px 4px 14px 14px" } }, children)));
}
function InquiryForm({ agentName, propertyId, propertyTitle, onSend }) {
    const [form, setForm] = useState({ name: "", email: "", phone: "", message: `I am interested in ${propertyTitle}. Could we schedule a viewing?` });
    const [err, setErr] = useState("");
    const [loading, setLoading] = useState(false);
    async function handleSend(e) {
        e.preventDefault();
        setErr("");
        if (!form.name.trim() || !isValidEmail(form.email) || !form.phone.trim() || !form.message.trim()) {
            setErr("Please enter your name, a valid email, phone number, and message.");
            return;
        }
        setLoading(true);
        try {
            await HAVEN_API.createInquiry({
                property_id: propertyId,
                property_title: propertyTitle,
                agent_name: agentName,
                name: form.name.trim(),
                email: form.email.trim(),
                phone: form.phone.trim(),
                message: form.message.trim()
            });
            onSend();
        } catch (error) {
            setErr((error && error.message) || "Failed to send inquiry.");
        } finally {
            setLoading(false);
        }
    }
    return (element("form", { onSubmit: handleSend, className: "flex flex-col gap-3" },
        element("p", { className: "text-xs tracking-widest uppercase mb-1", style: { color: "#c9a96e" } },
            "Send Inquiry to ",
            agentName),
        [
            { label: "Your Name", key: "name", type: "text", ph: "Maria Santos" },
            { label: "Email", key: "email", type: "email", ph: "maria@email.com" },
            { label: "Phone", key: "phone", type: "tel", ph: "+63 917 555 0140" },
        ].map(({ label, key, type, ph }) => (element("div", { key: key },
            element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, label),
            element("input", { type: type, placeholder: ph, value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" }, onFocus: (e) => (e.target.style.borderColor = "#c9a96e"), onBlur: (e) => (e.target.style.borderColor = "#2a2418") })))),
        element("div", null,
            element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Message"),
            element("textarea", { rows: 3, value: form.message, onChange: (e) => setForm({ ...form, message: e.target.value }), className: "w-full px-3 py-2.5 rounded text-sm border outline-none resize-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" }, onFocus: (e) => (e.target.style.borderColor = "#c9a96e"), onBlur: (e) => (e.target.style.borderColor = "#2a2418") })),
        err && element("p", { className: "text-xs px-3 py-2 rounded", style: { color: "#f87171", background: "#1a0a0a", border: "1px solid #3a1515" } }, err),
        element("button", { type: "submit", disabled: loading, className: "w-full py-3 rounded text-sm font-semibold", style: { background: loading ? "#a08050" : "#c9a96e", color: "#0a0a0a" } }, loading ? "Sending…" : "Send Inquiry")));
}
function PropertySummaryCard({ p, showPrice }) {
    return (element("div", { className: "rounded-lg border overflow-hidden", style: { background: "#111111", borderColor: "#2a2418" } },
        element("div", { style: { height: 160, background: "#1a1a1a" } },
            element("img", { src: p.img, alt: p.title, className: "w-full h-full object-cover opacity-75" })),
        element("div", { className: "p-4" },
            element("p", { className: "font-semibold text-sm mb-0.5", style: { color: "#f0e6c8" } }, p.title),
            element("p", { className: "text-xs mb-3", style: { color: "#7a6e58" } }, p.address),
            showPrice && (element("p", { className: "text-xl font-semibold mb-2", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, p.price)),
            element("div", { className: "flex gap-4 text-xs", style: { color: "#5a5248" } },
                element("span", null,
                    p.beds,
                    " Beds"),
                element("span", null,
                    p.baths,
                    " Baths"),
                element("span", null,
                    p.sqft.toLocaleString(),
                    " ft\u00B2")),
            element("div", { className: "mt-3 pt-3 border-t flex items-center gap-2", style: { borderColor: "#2a2418" } },
                element("div", { className: "w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold", style: { background: "#c9a96e", color: "#0a0a0a" } }, p.agent.split(" ").map(w => w[0]).join("")),
                element("div", null,
                    element("p", { className: "text-xs font-medium", style: { color: "#f0e6c8" } }, p.agent),
                    element("p", { className: "text-xs", style: { color: "#7a6e58" } }, "Listing Agent"))))));
}
function ReservationForm({ property, data, onChange, onSubmit }) {
    const [err, setErr] = useState("");
    const [loading, setLoading] = useState(false);
    async function handleSubmit(e) {
        e.preventDefault();
        setErr("");
        if (!String(data.clientName || "").trim() || !isValidEmail(data.clientEmail) || !String(data.clientPhone || "").trim() || !data.viewingDate) {
            setErr("Please fill in client name, a valid email, phone number, and preferred viewing date.");
            return;
        }
        setLoading(true);
        try {
            const created = await HAVEN_API.createReservation({
                property_id: property.id,
                property_title: property.title,
                agent_name: property.agent,
                client_name: data.clientName.trim(),
                client_email: data.clientEmail.trim(),
                client_phone: data.clientPhone.trim(),
                viewing_date: data.viewingDate,
                notes: (data.notes || "").trim()
            });
            onSubmit(created);
        } catch (error) {
            setErr((error && error.message) || "Could not create reservation.");
        } finally {
            setLoading(false);
        }
    }
    const set = (k, v) => onChange({ ...data, [k]: v });
    return (element("form", { onSubmit: handleSubmit, className: "flex flex-col gap-3" },
        [
            { label: "Client Full Name", key: "clientName", type: "text", ph: "Juan dela Cruz" },
            { label: "Client Email", key: "clientEmail", type: "email", ph: "jdelacruz@gmail.com" },
            { label: "Client Phone", key: "clientPhone", type: "tel", ph: "+63 917 555 0282" },
        ].map(({ label, key, type, ph }) => (element("div", { key: key },
            element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, label),
            element("input", { type: type, placeholder: ph, value: data[key] || "", onChange: (e) => set(key, e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" }, onFocus: (e) => (e.target.style.borderColor = "#c9a96e"), onBlur: (e) => (e.target.style.borderColor = "#2a2418") })))),
        element("div", null,
            element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Preferred Viewing Date"),
            element("input", { type: "date", value: data.viewingDate || "", onChange: (e) => set("viewingDate", e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8", colorScheme: "dark" }, onFocus: (e) => (e.target.style.borderColor = "#c9a96e"), onBlur: (e) => (e.target.style.borderColor = "#2a2418") })),
        element("div", null,
            element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Notes"),
            element("textarea", { rows: 2, placeholder: "Any notes for the agent\u2026", value: data.notes || "", onChange: (e) => set("notes", e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none resize-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" }, onFocus: (e) => (e.target.style.borderColor = "#c9a96e"), onBlur: (e) => (e.target.style.borderColor = "#2a2418") })),
        err && element("p", { className: "text-xs px-3 py-2 rounded", style: { color: "#f87171", background: "#1a0a0a", border: "1px solid #3a1515" } }, err),
        element("button", { type: "submit", disabled: loading, className: "w-full py-3 rounded text-sm font-semibold", style: { background: loading ? "#a08050" : "#c9a96e", color: "#0a0a0a" } }, loading ? "Saving Reservation\u2026" : "Confirm Reservation \u2192")));
}
function DownPaymentForm({ property, data, onChange, onSubmit }) {
    const set = (k, v) => onChange({ ...data, [k]: v });
    const pct = parseFloat(data.dpPercent || "10");
    const dpAmt = (property.priceRaw * pct) / 100;
    const loanAmt = property.priceRaw - dpAmt;
    // Preset quick-select options
    const presets = [10, 15, 20];
    function handleSubmit(e) {
        e.preventDefault();
        onChange({ ...data, dpAmount: dpAmt.toString(), loanAmount: loanAmt.toString() });
        onSubmit();
    }
    return (element("form", { onSubmit: handleSubmit, className: "flex flex-col gap-4" },
        element("div", { className: "p-3 rounded border", style: { background: "#1a1a1a", borderColor: "#2a2418" } },
            element("p", { className: "text-xs mb-1", style: { color: "#7a6e58" } }, "Property Price"),
            element("p", { className: "text-lg font-semibold", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, property.price)),
        element("div", { className: "flex items-start gap-2 p-3 rounded text-xs leading-relaxed", style: { background: "#1a1500", border: "1px solid #2a2418", color: "#a08050" } },
            element("svg", { width: "14", height: "14", fill: "none", viewBox: "0 0 24 24", stroke: "#c9a96e", strokeWidth: "2", className: "flex-shrink-0 mt-0.5" },
                element("path", { strokeLinecap: "round", strokeLinejoin: "round", d: "M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" })),
            "Reservation requires a minimum down payment of ",
            element("strong", { className: "mx-1", style: { color: "#c9a96e" } }, "10%"),
            " up to ",
            element("strong", { className: "mx-1", style: { color: "#c9a96e" } }, "20%"),
            " of the total property price."),
        element("div", null,
            element("label", { className: "block text-xs mb-2", style: { color: "#7a6e58" } }, "Select Down Payment Rate"),
            element("div", { className: "grid grid-cols-3 gap-2 mb-3" }, presets.map((p) => (element("button", { type: "button", key: p, onClick: () => set("dpPercent", String(p)), className: "py-3 rounded border text-sm font-semibold transition-all", style: {
                    borderColor: pct === p ? "#c9a96e" : "#2a2418",
                    background: pct === p ? "#2a1f0a" : "#1a1a1a",
                    color: pct === p ? "#c9a96e" : "#7a6e58",
                } },
                p,
                "%")))),
            element("input", { type: "range", min: "10", max: "20", step: "1", value: pct, onChange: (e) => set("dpPercent", e.target.value), className: "w-full", style: { accentColor: "#c9a96e" } }),
            element("div", { className: "flex justify-between text-xs mt-1", style: { color: "#5a5248" } },
                element("span", null,
                    "10% ",
                    element("span", { style: { color: "#5a5248" } }, "(min)")),
                element("span", { style: { color: "#c9a96e", fontWeight: 700 } },
                    pct,
                    "% selected"),
                element("span", null,
                    "20% ",
                    element("span", { style: { color: "#5a5248" } }, "(max)")))),
        element("div", { className: "grid grid-cols-2 gap-3" },
            element("div", { className: "p-3 rounded border", style: { background: "#1a1a1a", borderColor: "#c9a96e50" } },
                element("p", { className: "text-xs mb-1", style: { color: "#7a6e58" } }, "Down Payment Due"),
                element("p", { className: "text-sm font-bold", style: { color: "#c9a96e" } },
                    "\u20B1",
                    dpAmt.toLocaleString("en-PH", { minimumFractionDigits: 2 })),
                element("p", { className: "text-xs mt-0.5", style: { color: "#5a5248" } },
                    pct,
                    "% of price")),
            element("div", { className: "p-3 rounded border", style: { background: "#1a1a1a", borderColor: "#2a2418" } },
                element("p", { className: "text-xs mb-1", style: { color: "#7a6e58" } }, "Remaining Balance"),
                element("p", { className: "text-sm font-bold", style: { color: "#f0e6c8" } },
                    "\u20B1",
                    loanAmt.toLocaleString("en-PH", { minimumFractionDigits: 2 })),
                element("p", { className: "text-xs mt-0.5", style: { color: "#5a5248" } },
                    100 - pct,
                    "% financed"))),
        element("div", null,
            element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Interest Rate (% per annum)"),
            element("input", { type: "number", min: "3", max: "20", step: "0.25", placeholder: "6.5", value: data.interestRate || "", onChange: (e) => set("interestRate", e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" }, onFocus: (e) => (e.target.style.borderColor = "#c9a96e"), onBlur: (e) => (e.target.style.borderColor = "#2a2418") })),
        element("div", null,
            element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Loan Term (years)"),
            element("select", { value: data.termYears || "20", onChange: (e) => set("termYears", e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } }, [5, 10, 15, 20, 25, 30].map(y => element("option", { key: y, value: y },
                y,
                " years")))),
        element("button", { type: "submit", className: "w-full py-3 rounded text-sm font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, "Proceed to Mode of Payment \u2192")));
}
function PaymentSummaryCard({ p, paymentData }) {
    const pct = parseFloat(paymentData.dpPercent || "10");
    const dpAmt = (p.priceRaw * pct) / 100;
    return (element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
        element("p", { className: "text-xs tracking-widest uppercase mb-4", style: { color: "#c9a96e" } }, "Payment Summary"),
        element("p", { className: "font-semibold text-sm mb-1", style: { color: "#f0e6c8" } }, p.title),
        element("p", { className: "text-xs mb-4", style: { color: "#7a6e58" } }, p.address),
        [
            { label: "Property Price", value: p.price },
            { label: "Down Payment (%)", value: `${pct}%` },
            { label: "Down Payment Amount", value: `₱${dpAmt.toLocaleString("en-PH", { minimumFractionDigits: 2 })}`, highlight: true },
            { label: "Loan Amount", value: `₱${(p.priceRaw - dpAmt).toLocaleString("en-PH", { minimumFractionDigits: 2 })}` },
            { label: "Interest Rate", value: `${paymentData.interestRate || "—"}% p.a.` },
            { label: "Loan Term", value: `${paymentData.termYears || "—"} years` },
        ].map(({ label, value, highlight }) => (element("div", { key: label, className: "flex justify-between items-center py-2 border-b", style: { borderColor: "#1e1e1e" } },
            element("span", { className: "text-xs", style: { color: "#7a6e58" } }, label),
            element("span", { className: "text-xs font-semibold", style: { color: highlight ? "#c9a96e" : "#f0e6c8" } }, value))))));
}
function ModeOfPaymentForm({ property, paymentData, reservationData, data, onChange, onSubmit }) {
    const [err, setErr] = useState("");
    const [loading, setLoading] = useState(false);
    const set = (k, v) => onChange({ ...data, [k]: v });
    const modes = ["Bank Transfer", "Cash", "Cheque", "Online (GCash/Maya)"];
    async function handleSubmit(e) {
        e.preventDefault();
        setErr("");
        if ((data.modeType === "Bank Transfer" || data.modeType === "Cheque") && (!String(data.bankName || "").trim() || !String(data.accountNo || "").trim() || !String(data.accountName || "").trim())) {
            setErr("Please enter Bank Name, Account Number, and Account Name.");
            return;
        }
        if (data.modeType === "Online (GCash/Maya)" && !String(data.ewalletNo || "").trim()) {
            setErr("Please enter your Mobile Number / E-wallet.");
            return;
        }
        if (!String(data.refNo || "").trim()) {
            setErr("Please enter a Reference / OR Number.");
            return;
        }
        setLoading(true);
        try {
            const price = property.priceRaw;
            const dpPct = parseFloat((paymentData && paymentData.dpPercent) || "10") / 100;
            const dp = price * dpPct;
            const loan = price - dp;
            const annualRate = parseFloat((paymentData && paymentData.interestRate) || "6.5") / 100;
            const monthlyRate = annualRate / 12;
            const termYears = parseInt((paymentData && paymentData.termYears) || "20", 10);
            const n = termYears * 12;
            const monthlyAmort = monthlyRate === 0
                ? loan / n
                : (loan * monthlyRate * Math.pow(1 + monthlyRate, n)) / (Math.pow(1 + monthlyRate, n) - 1);
            const totalPayment = monthlyAmort * n + dp;
            await HAVEN_API.createRevenue({
                property_id: property.id,
                reservation_id: (reservationData && reservationData.id) || null,
                property_title: property.title,
                client_name: (reservationData && reservationData.clientName) || "Client",
                mode_type: data.modeType,
                ref_no: data.refNo.trim(),
                down_payment: Number(dp.toFixed(2)),
                total_revenue: Number(totalPayment.toFixed(2)),
            });
            onSubmit();
        } catch (error) {
            setErr((error && error.message) || "Failed to record payment in Supabase. Transaction not confirmed.");
        } finally {
            setLoading(false);
        }
    }
    return (element("form", { onSubmit: handleSubmit, className: "flex flex-col gap-4" },
        element("div", null,
            element("label", { className: "block text-xs mb-2", style: { color: "#7a6e58" } }, "Select Mode"),
            element("div", { className: "grid grid-cols-2 gap-2" }, modes.map((m) => (element("button", { type: "button", key: m, onClick: () => set("modeType", m), className: "py-3 px-3 rounded border text-xs font-medium transition-all text-left", style: {
                    borderColor: data.modeType === m ? "#c9a96e" : "#2a2418",
                    background: data.modeType === m ? "#2a1f0a" : "#1a1a1a",
                    color: data.modeType === m ? "#c9a96e" : "#7a6e58",
                } },
                data.modeType === m && element("span", { className: "mr-1" }, "\u2713"),
                m))))),
        (data.modeType === "Bank Transfer" || data.modeType === "Cheque") && (element(fragment, null, [
            { label: "Bank Name", key: "bankName", ph: "BDO / BPI / Metrobank" },
            { label: "Account Number", key: "accountNo", ph: "1234-5678-9012" },
            { label: "Account Name", key: "accountName", ph: "HAVEN REAL ESTATE GROUP" },
        ].map(({ label, key, ph }) => (element("div", { key: key },
            element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, label),
            element("input", { type: "text", placeholder: ph, value: data[key] || "", onChange: (e) => set(key, e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" }, onFocus: (e) => (e.target.style.borderColor = "#c9a96e"), onBlur: (e) => (e.target.style.borderColor = "#2a2418") })))))),
        data.modeType === "Online (GCash/Maya)" && (element("div", null,
            element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Mobile Number / E-wallet"),
            element("input", { type: "text", placeholder: "+63 917 555 0000", value: data.ewalletNo || "", onChange: (e) => set("ewalletNo", e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" }, onFocus: (e) => (e.target.style.borderColor = "#c9a96e"), onBlur: (e) => (e.target.style.borderColor = "#2a2418") }))),
        element("div", null,
            element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Reference / OR Number"),
            element("input", { type: "text", placeholder: "REF-20260904-0001", value: data.refNo || "", onChange: (e) => set("refNo", e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" }, onFocus: (e) => (e.target.style.borderColor = "#c9a96e"), onBlur: (e) => (e.target.style.borderColor = "#2a2418") })),
        err && element("p", { className: "text-xs px-3 py-2 rounded", style: { color: "#f87171", background: "#1a0a0a", border: "1px solid #3a1515" } }, err),
        element("button", { type: "submit", disabled: loading, className: "w-full py-3 rounded text-sm font-semibold", style: { background: loading ? "#a08050" : "#c9a96e", color: "#0a0a0a" } }, loading ? "Recording Payment\u2026" : "Confirm Payment & Compute Revenue \u2192")));
}
// ─── Revenue Computation ─────────────────────────────────────────────────────
function RevenueComputation({ property, paymentData, modeData, reservationData, onReset }) {
    const price = property.priceRaw;
    const dpPct = parseFloat(paymentData.dpPercent || "10") / 100;
    const dp = price * dpPct;
    const loan = price - dp;
    const annualRate = parseFloat(paymentData.interestRate || "6.5") / 100;
    const monthlyRate = annualRate / 12;
    const termYears = parseInt(paymentData.termYears || "20");
    const n = termYears * 12;
    // Monthly amortization (standard reducing balance)
    const monthlyAmort = monthlyRate === 0
        ? loan / n
        : (loan * monthlyRate * Math.pow(1 + monthlyRate, n)) / (Math.pow(1 + monthlyRate, n) - 1);
    const totalPayment = monthlyAmort * n + dp;
    const totalInterest = totalPayment - price;
    const totalRevenue = totalPayment;
    // Amortization schedule first 12 months
    const schedule = [];
    let balance = loan;
    for (let i = 1; i <= Math.min(12, n); i++) {
        const interestPortion = balance * monthlyRate;
        const principalPortion = monthlyAmort - interestPortion;
        balance -= principalPortion;
        schedule.push({ month: i, principal: principalPortion, interest: interestPortion, balance: Math.max(0, balance) });
    }
    const fmt = (v) => `₱${v.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    return (element("div", null,
        element(StepHeader, { step: 6, total: 6, title: "Revenue & Interest Computation", sub: "Complete transaction summary" }),
        element("div", { className: "flex items-center gap-3 p-4 rounded-lg border mb-6", style: { background: "#0d2a1a", borderColor: "#1a4a2a" } },
            element("div", { className: "w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0", style: { background: "#1a4a2a" } },
                element("svg", { width: "20", height: "20", fill: "none", viewBox: "0 0 24 24", stroke: "#6fcf97", strokeWidth: "2" },
                    element("path", { strokeLinecap: "round", strokeLinejoin: "round", d: "M4.5 12.75l6 6 9-13.5" }))),
            element("div", null,
                element("p", { className: "text-sm font-semibold", style: { color: "#6fcf97" } }, "Transaction Confirmed"),
                element("p", { className: "text-xs", style: { color: "#5a8a6a" } },
                    "Reservation for ",
                    property.title,
                    " \u2014 ",
                    modeData.modeType,
                    " \u00B7 Ref: ",
                    modeData.refNo || "PENDING"))),
        element("div", { className: "grid grid-cols-1 md:grid-cols-2 gap-5 mb-5" },
            element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
                element("p", { className: "text-xs tracking-widest uppercase mb-4", style: { color: "#c9a96e" } }, "Transaction Details"),
                [
                    { label: "Property", value: property.title },
                    { label: "Client", value: reservationData.clientName || "—" },
                    { label: "Agent", value: property.agent },
                    { label: "Mode of Payment", value: modeData.modeType },
                    { label: "Reference No.", value: modeData.refNo || "—" },
                    { label: "Viewing Date", value: reservationData.viewingDate || "—" },
                ].map(({ label, value }) => (element("div", { key: label, className: "flex justify-between py-2 border-b", style: { borderColor: "#1e1e1e" } },
                    element("span", { className: "text-xs", style: { color: "#7a6e58" } }, label),
                    element("span", { className: "text-xs font-medium", style: { color: "#f0e6c8" } }, value))))),
            element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
                element("p", { className: "text-xs tracking-widest uppercase mb-4", style: { color: "#c9a96e" } }, "Revenue Summary"),
                [
                    { label: "Property Price", value: fmt(price) },
                    { label: `Down Payment (${Math.round(dpPct * 100)}%)`, value: fmt(dp), gold: true },
                    { label: "Loan Amount", value: fmt(loan) },
                    { label: `Interest Rate`, value: `${paymentData.interestRate || "6.5"}% p.a.` },
                    { label: "Loan Term", value: `${termYears} years (${n} months)` },
                    { label: "Monthly Amortization", value: fmt(monthlyAmort), gold: true },
                    { label: "Total Interest", value: fmt(totalInterest), highlight: true },
                    { label: "Total Revenue", value: fmt(totalRevenue), big: true },
                ].map(({ label, value, gold, highlight, big }) => (element("div", { key: label, className: `flex justify-between py-2 border-b ${big ? "mt-1" : ""}`, style: { borderColor: big ? "#c9a96e30" : "#1e1e1e" } },
                    element("span", { className: "text-xs", style: { color: highlight ? "#c9a96e" : "#7a6e58" } }, label),
                    element("span", { className: `font-semibold ${big ? "text-base" : "text-xs"}`, style: { color: big || gold ? "#c9a96e" : highlight ? "#d4b97a" : "#f0e6c8" } }, value)))))),
        element("div", { className: "rounded-lg border overflow-hidden mb-6", style: { borderColor: "#2a2418" } },
            element("div", { className: "px-5 py-3 border-b flex items-center justify-between", style: { background: "#111111", borderColor: "#2a2418" } },
                element("p", { className: "text-xs tracking-widest uppercase", style: { color: "#c9a96e" } }, "Amortization Schedule (First 12 Months)"),
                element("span", { className: "text-xs", style: { color: "#7a6e58" } },
                    "Balance after: ",
                    fmt(schedule[11]?.balance ?? 0))),
            element("div", { className: "overflow-x-auto", style: { background: "#0f0f0f" } },
                element("table", { className: "w-full text-xs", style: { minWidth: 480 } },
                    element("thead", null,
                        element("tr", { style: { borderBottom: "1px solid #2a2418" } }, ["Month", "Payment", "Principal", "Interest", "Balance"].map((h) => (element("th", { key: h, className: "px-4 py-2.5 text-left font-medium", style: { color: "#7a6e58" } }, h))))),
                    element("tbody", null, schedule.map((row) => (element("tr", { key: row.month, style: { borderBottom: "1px solid #1a1a1a" } },
                        element("td", { className: "px-4 py-2.5", style: { color: "#5a5248" } }, row.month),
                        element("td", { className: "px-4 py-2.5 font-mono", style: { color: "#c9a96e" } }, fmt(monthlyAmort)),
                        element("td", { className: "px-4 py-2.5 font-mono", style: { color: "#f0e6c8" } }, fmt(row.principal)),
                        element("td", { className: "px-4 py-2.5 font-mono", style: { color: "#a08050" } }, fmt(row.interest)),
                        element("td", { className: "px-4 py-2.5 font-mono", style: { color: "#7a6e58" } }, fmt(row.balance))))))))),
        element("button", { onClick: onReset, className: "px-6 py-3 rounded text-sm font-semibold border transition-all", style: { borderColor: "#2a2418", color: "#c9a96e", background: "transparent" } }, "\u2190 Start New Transaction")));
}

return CustomerFlow;})();

const ERDPage=(()=>{
function ERDPage({ onBack }) {
    return (element("div", { className: "min-h-screen flex flex-col", style: { background: "#0a0a0a" } },
        element("header", { className: "flex items-center justify-between px-6 py-4 border-b sticky top-0 z-20", style: { background: "#111111", borderColor: "#2a2418" } },
            element("div", { className: "flex items-center gap-3" },
                element("div", { className: "w-7 h-7 rounded-sm flex items-center justify-center", style: { background: "#c9a96e" } },
                    element("svg", { width: "14", height: "14", viewBox: "0 0 14 14", fill: "none" },
                        element("path", { d: "M7 1L13 7L7 13L1 7L7 1Z", fill: "#0a0a0a" }))),
                element("span", { style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e", letterSpacing: "0.1em", fontSize: 16, fontWeight: 600 } }, "HAVEN"),
                element("span", { className: "text-xs px-2 py-0.5 rounded", style: { background: "#1e1e1e", color: "#7a6e58" } }, "System Design")),
            element("div", { className: "flex items-center gap-3" },
                element("button", { onClick: onBack, className: "text-xs px-4 py-2 rounded border transition-all", style: { borderColor: "#2a2418", color: "#c9a96e", background: "transparent" } }, "\u2190 Back to Portal"))),
        element("div", { className: "flex-1 p-6 overflow-auto" },
            element("div", { className: "mb-6" },
                element("p", { className: "text-xs tracking-widest uppercase mb-1", style: { color: "#c9a96e" } }, "System Blueprint"),
                element("h1", { style: { fontFamily: "'DM Serif Display', serif", color: "#f0e6c8", fontSize: 26, fontWeight: 300 } }, "Entity Relationship Diagram"),
                element("p", { className: "text-sm mt-1", style: { color: "#7a6e58" } }, "Customer \u2192 Catalogue \u2192 Communicate \u2192 Agent \u2192 Reserve \u2192 Payment \u2192 Revenue")),
            element("div", { className: "mb-8" },
                element(FlowDiagram, null)),
            element("div", { className: "mb-6" },
                element("p", { className: "text-xs tracking-widest uppercase mb-4", style: { color: "#c9a96e" } }, "Database Entities")),
            element("div", { className: "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4" },
                element(ERDTable, { title: "CUSTOMER", color: "#c9a96e", fields: [
                        { name: "customer_id", type: "INT", pk: true },
                        { name: "full_name", type: "VARCHAR(120)" },
                        { name: "email", type: "VARCHAR(120)", unique: true },
                        { name: "phone", type: "VARCHAR(20)" },
                        { name: "address", type: "TEXT" },
                        { name: "id_type", type: "VARCHAR(40)" },
                        { name: "id_number", type: "VARCHAR(60)" },
                        { name: "created_at", type: "TIMESTAMP" },
                    ] }),
                element(ERDTable, { title: "AGENT", color: "#d4b97a", fields: [
                        { name: "agent_id", type: "INT", pk: true },
                        { name: "full_name", type: "VARCHAR(120)" },
                        { name: "email", type: "VARCHAR(120)", unique: true },
                        { name: "phone", type: "VARCHAR(20)" },
                        { name: "license_no", type: "VARCHAR(60)" },
                        { name: "commission_rate", type: "DECIMAL(5,2)" },
                        { name: "status", type: "ENUM(active, inactive)" },
                        { name: "created_at", type: "TIMESTAMP" },
                    ] }),
                element(ERDTable, { title: "PROPERTY", color: "#e8c98a", fields: [
                        { name: "property_id", type: "INT", pk: true },
                        { name: "agent_id", type: "INT", fk: true },
                        { name: "title", type: "VARCHAR(180)" },
                        { name: "address", type: "TEXT" },
                        { name: "type", type: "ENUM(Apartment,Villa,Penthouse,Townhouse)" },
                        { name: "price", type: "DECIMAL(18,2)" },
                        { name: "beds", type: "TINYINT" },
                        { name: "baths", type: "TINYINT" },
                        { name: "sqft", type: "INT" },
                        { name: "status", type: "ENUM(Available,Reserved,Sold)" },
                        { name: "listed_at", type: "TIMESTAMP" },
                    ] }),
                element(ERDTable, { title: "INQUIRY", color: "#b89050", fields: [
                        { name: "inquiry_id", type: "INT", pk: true },
                        { name: "customer_id", type: "INT", fk: true },
                        { name: "property_id", type: "INT", fk: true },
                        { name: "agent_id", type: "INT", fk: true },
                        { name: "message", type: "TEXT" },
                        { name: "status", type: "ENUM(pending,responded,closed)" },
                        { name: "created_at", type: "TIMESTAMP" },
                        { name: "responded_at", type: "TIMESTAMP" },
                    ] }),
                element(ERDTable, { title: "RESERVATION", color: "#a07840", fields: [
                        { name: "reservation_id", type: "INT", pk: true },
                        { name: "customer_id", type: "INT", fk: true },
                        { name: "property_id", type: "INT", fk: true },
                        { name: "agent_id", type: "INT", fk: true },
                        { name: "reserved_at", type: "TIMESTAMP" },
                        { name: "viewing_date", type: "DATE" },
                        { name: "hold_until", type: "TIMESTAMP" },
                        { name: "status", type: "ENUM(pending,confirmed,cancelled)" },
                        { name: "notes", type: "TEXT" },
                    ] }),
                element(ERDTable, { title: "PAYMENT", color: "#c9a96e", fields: [
                        { name: "payment_id", type: "INT", pk: true },
                        { name: "reservation_id", type: "INT", fk: true },
                        { name: "customer_id", type: "INT", fk: true },
                        { name: "payment_type", type: "ENUM(down_payment,installment,full)" },
                        { name: "amount_paid", type: "DECIMAL(18,2)" },
                        { name: "payment_date", type: "TIMESTAMP" },
                        { name: "reference_no", type: "VARCHAR(80)" },
                        { name: "status", type: "ENUM(pending,verified,failed)" },
                    ] }),
                element(ERDTable, { title: "PAYMENT_MODE", color: "#d4b97a", fields: [
                        { name: "mode_id", type: "INT", pk: true },
                        { name: "payment_id", type: "INT", fk: true },
                        { name: "mode_type", type: "ENUM(Bank Transfer,Cash,Cheque,Online)" },
                        { name: "bank_name", type: "VARCHAR(80)" },
                        { name: "account_no", type: "VARCHAR(40)" },
                        { name: "account_name", type: "VARCHAR(120)" },
                        { name: "proof_url", type: "TEXT" },
                    ] }),
                element(ERDTable, { title: "REVENUE", color: "#e8c98a", fields: [
                        { name: "revenue_id", type: "INT", pk: true },
                        { name: "property_id", type: "INT", fk: true },
                        { name: "reservation_id", type: "INT", fk: true },
                        { name: "property_price", type: "DECIMAL(18,2)" },
                        { name: "down_payment", type: "DECIMAL(18,2)" },
                        { name: "loan_amount", type: "DECIMAL(18,2)" },
                        { name: "interest_rate", type: "DECIMAL(5,2)" },
                        { name: "term_years", type: "TINYINT" },
                        { name: "monthly_amort", type: "DECIMAL(18,2)" },
                        { name: "total_interest", type: "DECIMAL(18,2)" },
                        { name: "total_revenue", type: "DECIMAL(18,2)" },
                        { name: "computed_at", type: "TIMESTAMP" },
                    ] }),
                element(ERDTable, { title: "INSTALLMENT_SCHEDULE", color: "#b89050", fields: [
                        { name: "schedule_id", type: "INT", pk: true },
                        { name: "revenue_id", type: "INT", fk: true },
                        { name: "due_date", type: "DATE" },
                        { name: "amount_due", type: "DECIMAL(18,2)" },
                        { name: "principal", type: "DECIMAL(18,2)" },
                        { name: "interest", type: "DECIMAL(18,2)" },
                        { name: "balance", type: "DECIMAL(18,2)" },
                        { name: "paid_at", type: "TIMESTAMP" },
                        { name: "status", type: "ENUM(unpaid,paid,overdue)" },
                    ] })),
            element("div", { className: "mt-8 p-5 rounded-lg border", style: { background: "#111111", borderColor: "#2a2418" } },
                element("p", { className: "text-xs tracking-widest uppercase mb-4", style: { color: "#c9a96e" } }, "Relationships"),
                element("div", { className: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" }, [
                    { from: "CUSTOMER", to: "INQUIRY", rel: "1 → N", note: "A customer submits many inquiries" },
                    { from: "PROPERTY", to: "INQUIRY", rel: "1 → N", note: "A property receives many inquiries" },
                    { from: "AGENT", to: "PROPERTY", rel: "1 → N", note: "An agent manages many properties" },
                    { from: "CUSTOMER", to: "RESERVATION", rel: "1 → N", note: "A customer creates many reservations" },
                    { from: "RESERVATION", to: "PAYMENT", rel: "1 → N", note: "A reservation has many payments" },
                    { from: "PAYMENT", to: "PAYMENT_MODE", rel: "1 → 1", note: "Each payment has one mode" },
                    { from: "RESERVATION", to: "REVENUE", rel: "1 → 1", note: "Each reservation yields one revenue record" },
                    { from: "REVENUE", to: "INSTALLMENT_SCHEDULE", rel: "1 → N", note: "Revenue generates payment schedule" },
                    { from: "AGENT", to: "INQUIRY", rel: "1 → N", note: "Agent handles many inquiries" },
                ].map(({ from, to, rel, note }) => (element("div", { key: `${from}-${to}`, className: "flex items-start gap-3 p-3 rounded", style: { background: "#1a1a1a" } },
                    element("div", { className: "flex-shrink-0 mt-0.5" },
                        element("span", { className: "text-xs font-mono px-1.5 py-0.5 rounded", style: { background: "#2a2418", color: "#c9a96e" } }, rel)),
                    element("div", null,
                        element("p", { className: "text-xs font-semibold", style: { color: "#f0e6c8" } },
                            from,
                            " \u2192 ",
                            to),
                        element("p", { className: "text-xs mt-0.5", style: { color: "#7a6e58" } }, note))))))))));
}
function ERDTable({ title, color, fields }) {
    return (element("div", { className: "rounded-lg overflow-hidden border", style: { borderColor: "#2a2418" } },
        element("div", { className: "px-4 py-2.5", style: { background: color } },
            element("p", { className: "text-xs font-bold tracking-widest", style: { color: "#0a0a0a" } }, title)),
        element("div", { style: { background: "#111111" } }, fields.map((f, i) => (element("div", { key: f.name, className: "flex items-center justify-between px-4 py-2", style: { borderTop: i > 0 ? "1px solid #1e1e1e" : undefined } },
            element("div", { className: "flex items-center gap-2" },
                f.pk && element("span", { className: "text-xs px-1 rounded font-bold", style: { background: "#2a2418", color: "#c9a96e" } }, "PK"),
                f.fk && element("span", { className: "text-xs px-1 rounded font-bold", style: { background: "#1a2a1a", color: "#6fcf97" } }, "FK"),
                f.unique && element("span", { className: "text-xs px-1 rounded font-bold", style: { background: "#1a1a2a", color: "#a0a0ff" } }, "UQ"),
                !f.pk && !f.fk && !f.unique && element("span", { className: "w-6" }),
                element("span", { className: "text-xs font-mono", style: { color: "#f0e6c8" } }, f.name)),
            element("span", { className: "text-xs font-mono", style: { color: "#5a5248" } }, f.type)))))));
}
function FlowDiagram() {
    const steps = [
        { id: "customer", label: "CUSTOMER", sub: "Registers / Logs in", icon: "👤" },
        { id: "catalogue", label: "CATALOGUE", sub: "Browses listings", icon: "🏠" },
        { id: "communicate", label: "COMMUNICATE", sub: "Sends inquiry to agent", icon: "💬" },
        { id: "agent", label: "AGENT", sub: "Responds & qualifies", icon: "🤝" },
        { id: "reserve", label: "RESERVE", sub: "Property held 48 hrs", icon: "📋" },
        { id: "payment", label: "PAYMENT", sub: "Down payment submitted", icon: "💰" },
        { id: "mode", label: "MODE OF PAYMENT", sub: "Bank / Cash / Online", icon: "💳" },
        { id: "revenue", label: "REVENUE", sub: "Total + Interest computed", icon: "📊" },
    ];
    return (element("div", { className: "p-5 rounded-lg border", style: { background: "#111111", borderColor: "#2a2418" } },
        element("p", { className: "text-xs tracking-widest uppercase mb-5", style: { color: "#c9a96e" } }, "Transaction Flow"),
        element("div", { className: "flex flex-wrap gap-0 items-center" }, steps.map((step, i) => (element("div", { key: step.id, className: "flex items-center" },
            element("div", { className: "flex flex-col items-center", style: { minWidth: 100 } },
                element("div", { className: "w-14 h-14 rounded-full flex items-center justify-center text-2xl mb-2 border-2", style: { background: "#1a1a1a", borderColor: "#c9a96e" } }, step.icon),
                element("p", { className: "text-xs font-bold text-center tracking-wide", style: { color: "#c9a96e" } }, step.label),
                element("p", { className: "text-xs text-center mt-0.5", style: { color: "#5a5248", maxWidth: 90 } }, step.sub)),
            i < steps.length - 1 && (element("div", { className: "flex flex-col items-center mx-1 mb-8" },
                element("svg", { width: "28", height: "14", viewBox: "0 0 28 14", fill: "none" },
                    element("path", { d: "M0 7 H22 M18 2 L26 7 L18 12", stroke: "#c9a96e", strokeWidth: "1.5", strokeLinecap: "round", strokeLinejoin: "round" }))))))))));
}

return ERDPage;})();

document.querySelectorAll('[data-route]').forEach(b=>b.onclick=()=>navigate(b.dataset.route));
(async function initHavenAuth(){
  const client=window.getHavenSupabaseClient&&window.getHavenSupabaseClient();
  if(!client){authBooting=false;render();return;}
  try{
    const {data}=await client.auth.getSession();
    const session=data&&data.session;
    if(session&&session.user){
      const profile=await HAVEN_API.getProfileForUser(session.user);
      currentUser=profile;
      user=profile.name;
      route=profile.role==='agent'?'catalog':'flow';
    }
  }catch(e){
    currentUser=null;user='';route='login';
  }finally{
    authBooting=false;
    render();
  }
  client.auth.onAuthStateChange(async (event,session)=>{
    if(event==='SIGNED_OUT'||!session||!session.user){
      currentUser=null;user='';route='login';
      for(const f of frames.values())f.cleanups.forEach(c=>typeof c==='function'&&c());
      frames.clear();render();
      return;
    }
    if(event==='SIGNED_IN'||event==='TOKEN_REFRESHED'){
      try{
        const profile=await HAVEN_API.getProfileForUser(session.user);
        currentUser=profile;
        user=profile.name;
        if(route==='login')route=profile.role==='agent'?'catalog':'flow';
        render();
      }catch(e){}
    }
  });
})();
