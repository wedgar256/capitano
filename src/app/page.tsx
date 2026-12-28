import Image from "next/image";

const dogs = [
  {
    name: "Luna",
    detail: "A gentle soul learning to trust again",
    status: "Recovering",
    image:
      "https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=900&q=85",
    alt: "Golden retriever sitting in a sunny field",
    className: "dog-photo-luna",
  },
  {
    name: "Kito",
    detail: "Curious, playful, and ready for care",
    status: "Needs support",
    image:
      "https://images.unsplash.com/photo-1543466835-00a7907e9de1?auto=format&fit=crop&w=900&q=85",
    alt: "Small dog looking up at the camera",
    className: "dog-photo-kito",
  },
  {
    name: "Bambi",
    detail: "Finding her feet, one day at a time",
    status: "In treatment",
    image:
      "https://images.unsplash.com/photo-1551717743-49959800b1f6?auto=format&fit=crop&w=900&q=85",
    alt: "Rescue dog resting comfortably",
    className: "dog-photo-bambi",
  },
];

const care = [
  {
    number: "01",
    title: "Veterinary care",
    text: "Treatment, vaccinations, and the patient follow-up that helps a dog heal.",
  },
  {
    number: "02",
    title: "Food & shelter",
    text: "A safe place to rest, nourishing meals, and gentle daily care.",
  },
  {
    number: "03",
    title: "A home to call their own",
    text: "Rehabilitation and thoughtful matching with a safe, loving family.",
  },
];

function PawMark() {
  return (
    <span className="paw-mark" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
      <b />
    </span>
  );
}

export default function Home() {
  return (
    <main>
      <div className="announcement">
        <span className="announcement-dot" />
        Rescue. Rehabilitate. Rehome.
        <span className="announcement-divider">✳</span>
        Kampala, Uganda
      </div>

      <header className="site-header">
        <a className="brand" href="#top" aria-label="Paws of Hope home">
          <PawMark />
          <span>
            <strong>paws of hope</strong>
            <small>UGANDA · DOG RESCUE</small>
          </span>
        </a>
        <nav className="desktop-nav" aria-label="Main navigation">
          <a href="#dogs">Dogs in our care</a>
          <a href="#impact">Our approach</a>
          <a href="#stories">Stories</a>
        </nav>
        <a className="button button-dark header-cta" href="#ways-to-help">
          Be part of a rescue <span aria-hidden="true">↗</span>
        </a>
      </header>

      <section className="hero" id="top">
        <div className="hero-copy">
          <p className="eyebrow"><span /> A little hope goes a long way</p>
          <h1>Every dog<br />deserves a <em>soft place</em><br />to land.</h1>
          <p className="hero-description">
            We help dogs across Uganda find safety, healing, and a way home.
            One rescue at a time, with care you can see.
          </p>
          <div className="hero-actions">
            <a className="button button-rust" href="#dogs">
              Meet the dogs <span aria-hidden="true">↗</span>
            </a>
            <a className="text-link" href="#impact">
              How we care <span aria-hidden="true">↓</span>
            </a>
          </div>
          <div className="hero-note">
            <span className="note-icon" aria-hidden="true">✳</span>
            <p><strong>Small acts, real second chances.</strong><br />Every story starts with someone who cares.</p>
          </div>
        </div>

        <div className="hero-visual">
          <div className="hero-image-wrap">
            <Image
              src="https://images.unsplash.com/photo-1583337130417-3346a1be7dee?auto=format&fit=crop&w=1400&q=90"
              alt="A happy dog enjoying a moment outdoors"
              fill
              priority
              unoptimized
              sizes="(max-width: 760px) 100vw, 52vw"
              className="hero-image"
            />
            <div className="image-caption">
              <span className="caption-paw"><PawMark /></span>
              <span><strong>Room to heal.</strong><small>Hope for what comes next.</small></span>
            </div>
          </div>
          <div className="hero-sticker" aria-label="Rescue, care, home">
            <span>RESCUE</span><i>✳</i><span>CARE</span><i>✳</i><span>HOME</span>
          </div>
          <div className="hero-scribble" aria-hidden="true">♡</div>
        </div>
      </section>

      <section className="promise-strip" aria-label="Our promise">
        <p>More than a rescue.</p>
        <span className="strip-flower" aria-hidden="true">✳</span>
        <p>A promise to show up.</p>
        <span className="strip-flower" aria-hidden="true">✳</span>
        <p>And keep showing up.</p>
      </section>

      <section className="dogs-section section-pad" id="dogs">
        <div className="section-heading">
          <div>
            <p className="eyebrow"><span /> Meet the ones who make it matter</p>
            <h2>Good things start<br />with <em>a name.</em></h2>
          </div>
          <p className="section-intro">
            Every dog has their own story, their own pace, and a future worth
            fighting for. Here are a few faces from our care community.
          </p>
        </div>

        <div className="demo-notice">
          <span aria-hidden="true">✳</span>
          Preview profiles — replace with verified rescue records before launch.
        </div>

        <div className="dog-grid">
          {dogs.map((dog, index) => (
            <article className={`dog-card dog-card-${index + 1}`} key={dog.name}>
              <div className={`dog-image ${dog.className}`}>
                <Image
                  src={dog.image}
                  alt={dog.alt}
                  fill
                  unoptimized
                  sizes="(max-width: 700px) 100vw, (max-width: 1000px) 50vw, 33vw"
                />
                <span className="sample-badge">Sample profile</span>
                <span className="dog-status">{dog.status}</span>
              </div>
              <div className="dog-info">
                <div><h3>{dog.name}</h3><p>{dog.detail}</p></div>
                <span className="dog-arrow" aria-hidden="true">↗</span>
              </div>
            </article>
          ))}
        </div>
        <p className="section-footnote">
          Names and photos shown are illustrative examples, not current animal records.
        </p>
      </section>

      <section className="impact-section" id="impact">
        <div className="impact-inner">
          <div className="impact-copy">
            <p className="eyebrow eyebrow-light"><span /> Care with nothing to hide</p>
            <h2>Kindness is<br />stronger when<br /><em>it’s accountable.</em></h2>
            <p>
              Trust matters. Our promise is simple: share the journey, record
              the care, and make it clear how support helps dogs in need.
            </p>
            <a className="button button-cream" href="#ways-to-help">
              How you can help <span aria-hidden="true">↗</span>
            </a>
          </div>
          <div className="care-list">
            {care.map((item) => (
              <article className="care-item" key={item.number}>
                <span className="care-number">{item.number}</span>
                <div><h3>{item.title}</h3><p>{item.text}</p></div>
                <span className="care-spark" aria-hidden="true">✳</span>
              </article>
            ))}
            <div className="transparency-note">
              <span aria-hidden="true">↗</span>
              <p><strong>Support should be visible.</strong><br />Donation and expense reporting can be connected when the site is configured.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="stories-section section-pad" id="stories">
        <div className="story-heading">
          <div>
            <p className="eyebrow"><span /> Little by little, life changes</p>
            <h2>It takes a village.<br /><em>And a little tail wag.</em></h2>
          </div>
          <p className="section-intro">
            Rescue is a team effort: neighbors, veterinary partners, foster
            homes, and people who choose to care.
          </p>
        </div>
        <div className="story-grid">
          <article className="story-card story-card-feature">
            <div className="story-photo story-photo-field" role="img" aria-label="Dog enjoying a walk outside">
              <span className="story-photo-label">A second chance, in progress</span>
            </div>
            <div className="story-content">
              <span className="story-tag">THE JOURNEY</span>
              <h3>From first safe night to feeling at home.</h3>
              <p>Every step forward deserves to be noticed. Every dog deserves time.</p>
            </div>
          </article>
          <article className="story-card story-card-secondary">
            <div className="story-photo story-photo-care" role="img" aria-label="Close-up of a cared-for dog">
              <span className="story-photo-label">Care, every day</span>
            </div>
            <div className="story-content">
              <span className="story-tag">THE EVERYDAY</span>
              <h3>Healing happens in the small moments.</h3>
              <p>Good food. Gentle hands. A reason to trust again.</p>
            </div>
          </article>
        </div>
        <p className="section-footnote">Story cards are illustrative placeholders until verified rescue stories are added.</p>
      </section>

      <section className="help-section" id="ways-to-help">
        <div className="help-flower" aria-hidden="true">✳</div>
        <p className="eyebrow"><span /> There’s room for you here</p>
        <h2>Be someone’s<br /><em>turning point.</em></h2>
        <p className="help-description">
          A safer tomorrow takes all of us. Share the mission, open your home,
          or help make reliable support possible.
        </p>
        <div className="help-actions">
          <a className="button button-dark" href="#impact">
            See how your support helps <span aria-hidden="true">↗</span>
          </a>
          <span className="help-note">Donation and contact channels need to be configured before launch.</span>
        </div>
      </section>

      <footer className="site-footer">
        <a className="brand footer-brand" href="#top" aria-label="Paws of Hope home">
          <PawMark />
          <span><strong>paws of hope</strong><small>UGANDA · DOG RESCUE</small></span>
        </a>
        <p>For every paw searching for a safe place to land.</p>
        <a className="back-top" href="#top">Back to top ↑</a>
        <div className="footer-bottom">
          <span>© Paws of Hope · Uganda</span>
          <span>Made with care in Uganda <b aria-hidden="true">♥</b></span>
        </div>
      </footer>
    </main>
  );
}
