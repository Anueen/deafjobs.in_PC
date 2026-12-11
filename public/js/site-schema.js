// DEAFJOBS.IN - GENERATED SITE IDENTITY
// Do not edit manually.
// Source: public/data/site-identity.json

const organization = {
  "@type": "Organization",
  "@id": "https://deafjobs.in/#organization",
  "name": "DeafJobs.in",
  "url": "https://deafjobs.in/",
  "logo": {
    "@type": "ImageObject",
    "url": "https://deafjobs.in/img/logo.png"
  },
  "description": "An independent job and career information platform for Deaf and Hard-of-Hearing candidates in India.",
  "slogan": "Equal Opportunity. Better Tomorrow.",
  "email": "contact@deafjobs.in",
  "areaServed": {
    "@type": "Country",
    "name": "India"
  },
  "founder": {
    "@id": "https://deafjobs.in/about#founder"
  },
  "sameAs": [
    "https://whatsapp.com/channel/0029VbE0CBEHltY44AABue3K"
  ],
  "contactPoint": [
    {
      "@type": "ContactPoint",
      "contactType": "candidate support",
      "email": "contact@deafjobs.in",
      "url": "https://deafjobs.in/contact",
      "areaServed": "IN"
    },
    {
      "@type": "ContactPoint",
      "contactType": "employer enquiries",
      "email": "hire@deafjobs.in",
      "url": "https://deafjobs.in/contact",
      "areaServed": "IN"
    }
  ]
};

const website = {
  "@type": "WebSite",
  "@id": "https://deafjobs.in/#website",
  "name": "DeafJobs.in",
  "url": "https://deafjobs.in/",
  "inLanguage": "en-IN",
  "publisher": {
    "@id": "https://deafjobs.in/#organization"
  }
};

const founder = {
  "@type": "Person",
  "@id": "https://deafjobs.in/about#founder",
  "name": "Anurag Kohli",
  "jobTitle": "Founder and Web Developer",
  "worksFor": {
    "@id": "https://deafjobs.in/#organization"
  }
};

export function createOrganization() {
  return structuredClone(organization);
}

export function createWebsite() {
  return structuredClone(website);
}

export function createFounder() {
  return structuredClone(founder);
}
